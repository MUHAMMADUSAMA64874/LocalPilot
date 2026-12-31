//! Offline HTTP integration tests. Only the custom provider is used. The full
//! discovery sweep would also contact the user's own runtimes, so exercise its
//! custom catalog path directly. Nothing here starts a model or opens a file.
use super::*;
use std::{
    cell::RefCell,
    io::{BufRead, BufReader, ErrorKind, Read, Write},
    net::{TcpListener, TcpStream},
    sync::{mpsc, Arc},
    thread,
    time::Duration,
};

const MODEL: &str = "fixture-local";
const QUESTION: &str = "What is a monthly total?";
const WAIT: Duration = Duration::from_secs(4);

fn listen() -> (TcpListener, String) {
    let server = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    server.set_nonblocking(true).unwrap();
    let url = format!("http://{}/v1", server.local_addr().unwrap());
    (server, url)
}

// Bound all waits, including the case where a failing client never connects.
// Check the complete request body in each test. Reject credentials or any
// other implicit header on this anonymous loopback transport.
fn receive(server: &TcpListener, expected: &str) -> (TcpStream, Value) {
    let deadline = Instant::now() + WAIT;
    let mut socket = loop {
        match server.accept() {
            Ok((socket, peer)) => {
                assert!(peer.ip().is_loopback());
                break socket;
            }
            Err(e) if e.kind() == ErrorKind::WouldBlock && Instant::now() < deadline => {
                thread::sleep(Duration::from_millis(1));
            }
            Err(e) => panic!("No {expected} request: {e}"),
        }
    };
    socket.set_nonblocking(false).unwrap();
    socket.set_read_timeout(Some(WAIT)).unwrap();
    socket.set_write_timeout(Some(WAIT)).unwrap();
    let mut reader = BufReader::new(&mut socket);
    let mut line = String::new();
    reader.read_line(&mut line).unwrap();
    assert_eq!(line, format!("{expected} HTTP/1.1\r\n"));
    let mut length = None;
    loop {
        line.clear();
        assert!(reader.read_line(&mut line).unwrap() > 0);
        if line == "\r\n" {
            break;
        }
        let (key, value) = line.split_once(':').unwrap();
        match key.to_ascii_lowercase().as_str() {
            "content-length" => length = Some(value.trim().parse::<usize>().unwrap()),
            "host" => assert_eq!(value.trim(), server.local_addr().unwrap().to_string()),
            "accept" | "content-type" | "connection" => {}
            _ => panic!("Unexpected request header {key}"),
        }
    }
    let n = length.expect("A bounded request is required");
    assert!(n < 16_384);
    let mut body = vec![0; n];
    reader.read_exact(&mut body).unwrap();
    let data = if expected.starts_with("GET ") {
        assert!(body.is_empty());
        Value::Null
    } else {
        serde_json::from_slice(&body).unwrap()
    };
    (socket, data)
}

fn reply(mut socket: TcpStream, content_type: &str, body: &str) {
    write!(
        socket,
        "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\n\r\n{body}",
        body.len()
    )
    .unwrap();
}

fn models(server: &TcpListener) {
    let (socket, _) = receive(server, "GET /v1/models");
    let json = json!({"data": [
        {"id":MODEL}, {"id":""}, {"name":"no-id"}, {"id":"fixture:cloud"},
        {"id":"fixture-CLOUD"}, {"id":"bad\nid"}, {"id":"bad\u{202e}id"}
    ]});
    reply(socket, "application/json", &json.to_string());
}

fn input(op: &str, url: &str) -> Value {
    json!({"op":op, "runtime":"custom", "model":MODEL, "url":url, "value":QUESTION,
           "context":"SYNTHETIC_OLD_TEXT", "file":"SYNTHETIC_NO_UPLOAD", "audio":"SYNTHETIC_NO_AUDIO"})
}

fn expected_chat() -> Value {
    json!({"model":MODEL, "temperature":0, "stream":true, "max_tokens":512,
           "messages":[{"role":"system","content":SYSTEM},{"role":"user","content":QUESTION}]})
}

fn custom(url: &str) -> Session {
    Session {
        http: Local::parse(url).unwrap(),
        model: MODEL.into(),
        builtin: false,
        device: "external",
    }
}

#[test]
fn custom_discovery_only_keeps_local_model_ids() {
    let (server, url) = listen();
    let worker = thread::spawn(move || models(&server));
    let ids = catalog("custom", &url, &Stop::default()).unwrap();
    worker.join().unwrap();
    assert_eq!(ids, [MODEL]);
}

#[test]
fn unlisted_model_is_rejected_before_sending_a_prompt() {
    let (server, url) = listen();
    let worker = thread::spawn(move || models(&server));
    let providers = Providers::new(PathBuf::from("missing-fixture-root"));
    let mut req = input("chat", &url);
    req["model"] = json!("unlisted");
    let error = providers
        .run(&req, &Stop::default(), |_, _| panic!("unexpected event"))
        .unwrap_err();
    worker.join().unwrap();
    assert!(error.contains("unavailable"), "{error}");
    assert_eq!(providers.resident.status()["starts"], 0);
}

#[test]
fn custom_benchmark_sends_exactly_the_21_synthetic_prompts() {
    let (server, url) = listen();
    let worker = thread::spawn(move || {
        models(&server);
        for c in suite::cases() {
            let (socket, req) = receive(&server, "POST /v1/chat/completions");
            assert_eq!(
                req,
                json!({
                    "model":MODEL, "temperature":0, "stream":false, "max_tokens":32,
                    "messages":[{"role":"system","content":c.chat_system()},
                                {"role":"user","content":c.text}]
                })
            );
            // Force one incorrect save and one exact but truncated answer.
            let mut answer = format!("{}{}", c.prefix, c.expected);
            if c.id == "3-en" {
                answer = answer.replace("save=no", "save=yes");
            }
            let reason = if c.id == "6-ur" { "length" } else { "stop" };
            let result = json!({"choices":[{"message":{"content":answer},"finish_reason":reason}],
                "usage":{"prompt_tokens_details":{"cached_tokens":3}}});
            reply(socket, "application/json", &result.to_string());
        }
    });
    let providers = Providers::new(PathBuf::from("missing-fixture-root"));
    let progress = RefCell::new(Vec::new());
    let result = providers
        .run(&input("test", &url), &Stop::default(), |event, info| {
            assert_eq!(event, "progress");
            progress.borrow_mut().push(info);
        })
        .unwrap();
    worker.join().unwrap();
    let progress = progress.into_inner();
    assert_eq!(progress.len(), 21);
    for (i, row) in progress.iter().enumerate() {
        assert_eq!(row["done"], i + 1);
        assert_eq!(row["total"], 21);
        assert_eq!(
            row["passed"],
            i + 1 - usize::from(i >= 8) - usize::from(i >= 15)
        );
    }
    assert_eq!(result["device"], "external");
    assert_eq!(result["passed"], 19);
    assert_eq!(result["total"], 21);
    assert_eq!(result["failed"], json!(["3-en", "6-ur"]));
    assert_eq!(result["cachedTokens"], 63);
    assert!(result["p50Ms"].as_u64().unwrap() <= result["p95Ms"].as_u64().unwrap());
    assert_eq!(providers.resident.status()["starts"], 0);
}

#[test]
fn custom_stream_emits_before_completion_and_omits_context_and_attachments() {
    let (server, url) = listen();
    let (tx, rx) = mpsc::channel();
    let worker = thread::spawn(move || {
        models(&server);
        let (mut socket, req) = receive(&server, "POST /v1/chat/completions");
        assert_eq!(req, expected_chat());
        socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream; charset=utf-8\r\nConnection: close\r\n\r\n").unwrap();
        let first = json!({"choices":[{"delta":{"content":"ماہانہ "}}]});
        write!(socket, "data: {first}\n\n").unwrap();
        // Do not produce the rest until the real HTTP callback has delivered
        // the first token. A client buffering until EOF will fail here.
        assert_eq!(rx.recv_timeout(WAIT).unwrap(), "ماہانہ ");
        let last = json!({"choices":[{"delta":{"content":"کل"},"finish_reason":"stop"}]});
        let usage = json!({"choices":[],"usage":{"prompt_tokens_details":{"cached_tokens":7}}});
        write!(socket, "data: {last}\n\ndata: {usage}\n\ndata: [DONE]\n\n").unwrap();
        assert_eq!(rx.recv_timeout(WAIT).unwrap(), "کل");
    });
    let providers = Providers::new(PathBuf::from("missing-fixture-root"));
    let result = providers
        .run(&input("chat", &url), &Stop::default(), |event, item| {
            assert_eq!(event, "token");
            tx.send(item).unwrap();
        })
        .unwrap();
    worker.join().unwrap();
    assert_eq!(result["text"], "ماہانہ کل");
    assert_eq!(result["cachedTokens"], 7);
    assert_eq!(result["device"], "external");
    assert!(result["firstMs"].as_u64().unwrap() <= result["elapsedMs"].as_u64().unwrap());
    assert_eq!(providers.resident.status()["starts"], 0);
}

fn cancel_stalled_request(mid_stream: bool) {
    let (server, url) = listen();
    let stop = Arc::new(Stop::default());
    let signal = stop.clone();
    let (tx, rx) = mpsc::channel();
    let (sent, seen) = mpsc::channel();
    let client = thread::spawn(move || {
        let result = custom(&url).chat(
            &input("chat", &url),
            &signal,
            |kind, token| {
                assert_eq!(kind, "token");
                sent.send(token).unwrap();
            },
            Instant::now(),
        );
        tx.send(result).unwrap();
    });
    let (mut socket, req) = receive(&server, "POST /v1/chat/completions");
    assert_eq!(req, expected_chat());
    if mid_stream {
        socket
            .write_all(
                b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n",
            )
            .unwrap();
        let first = json!({"choices":[{"delta":{"content":"partial"}}]});
        write!(socket, "data: {first}\n\n").unwrap();
        assert_eq!(seen.recv_timeout(WAIT).unwrap(), "partial");
    }
    // Let the client enter the next blocking read. The server holds its end
    // open until the deadline, even if the client's sending half shuts down.
    thread::sleep(Duration::from_millis(120));
    assert!(matches!(rx.try_recv(), Err(mpsc::TryRecvError::Empty)));
    let start = Instant::now();
    stop.cancel();
    let result = rx.recv_timeout(Duration::from_secs(1));
    let elapsed = start.elapsed();
    drop(socket);
    client.join().unwrap();
    assert_eq!(
        result
            .expect("Cancel did not interrupt the pending read")
            .unwrap_err(),
        "Stopped."
    );
    assert!(elapsed < Duration::from_secs(1), "Cancel took {elapsed:?}");
}

#[test]
fn cancel_interrupts_an_open_socket_with_no_reply() {
    cancel_stalled_request(false);
}

#[test]
fn cancel_interrupts_a_stalled_reply_after_the_first_token() {
    cancel_stalled_request(true);
}

#[test]
fn empty_invalid_and_incomplete_sse_fail_closed() {
    let samples = [
        "", ": keep-alive\n\n", "data: [DONE]\n\n", "data: malformed\n\n",
        "data: {\"error\":{\"message\":\"fixture failure\"}}\n\n",
        "data: {\"choices\":[{\"delta\":{\"content\":\"partial\"}}]}\n\ndata: [DONE]\n\n",
        "data: {\"choices\":[{\"delta\":{\"content\":\"short\"},\"finish_reason\":\"length\"}]}\n\n",
        "data: {\"choices\":[{\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n",
    ];
    for (i, sample) in samples.into_iter().enumerate() {
        let (server, url) = listen();
        let worker = thread::spawn(move || {
            let (socket, req) = receive(&server, "POST /v1/chat/completions");
            assert_eq!(req, expected_chat());
            reply(socket, "text/event-stream", sample);
        });
        let result = custom(&url).chat(
            &input("chat", &url),
            &Stop::default(),
            |_, _| {},
            Instant::now(),
        );
        worker.join().unwrap();
        assert!(
            result
                .as_ref()
                .map_or(true, |v| v["incomplete"] == true && v["text"] == "short"),
            "Invalid stream {i} returned a completed answer"
        );
    }
}

#[test]
fn revision_long_and_context() {
    let (server, url) = listen();
    let session = custom(&url);
    let mut req = input("chat", &url);
    req["value"] = json!(format!(
        "Summarize this report.\n{}FINAL_NOTE",
        "Original words. ".repeat(500)
    ));
    req["contextApproved"] = json!(true);
    let worker = thread::spawn(move || {
        let mut parts = 0;
        let mut last = false;
        loop {
            let (socket, body) = receive(&server, "POST /v1/chat/completions");
            let text = body["messages"][1]["content"].as_str().unwrap();
            assert!(text.len() < 3600);
            last |= text.contains("FINAL_NOTE");
            if body["stream"] == true {
                assert!(text.contains("SYNTHETIC_OLD_TEXT"));
                assert!(body["max_tokens"].as_u64().unwrap() > 160);
                assert!(last && parts >= 2);
                reply(socket,"text/event-stream","data: {\"choices\":[{\"delta\":{\"content\":\"Done\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n");
                return;
            }
            parts += 1;
            reply(
                socket,
                "application/json",
                r#"{"choices":[{"message":{"content":"original ideas"},"finish_reason":"stop"}]}"#,
            );
        }
    });
    let out = session
        .chat(&req, &Stop::default(), |_, _| {}, Instant::now())
        .unwrap();
    assert_eq!(out["text"], "Done");
    worker.join().unwrap();
}

#[test]
fn revision_local_context_only_when_approved() {
    let (server, url) = listen();
    let mut r = input("chat", &url);
    r["contextApproved"] = json!(true);
    let worker = thread::spawn(move || {
        let (socket, v) = receive(&server, "POST /v1/chat/completions");
        reply(socket,"text/event-stream","data: {\"choices\":[{\"delta\":{\"content\":\"Blue\"},\"finish_reason\":\"stop\"}]}\n\n");
        v.to_string()
    });
    custom(&url)
        .chat(&r, &Stop::default(), |_, _| {}, Instant::now())
        .unwrap();
    let v = worker.join().unwrap();
    assert!(v.contains("SYNTHETIC_OLD_TEXT"));
    assert!(!v.contains("SYNTHETIC_NO_UPLOAD"));
}

#[test]
fn originals_in_order_with_last_line_task() {
    for (task, word) in [
        ("Translate to Urdu.", "The budget was approved. "),
        ("Is ka tarjuma English mein karo.", "Saal ka hisaab hai. "),
        (
            "اس کا انگریزی میں ترجمہ کریں۔",
            "یہ سالانہ حساب کی رپورٹ ہے۔ ",
        ),
    ] {
        for size in [1000, 3000, 10000] {
            let (server, url) = listen();
            let session = custom(&url);
            let original = format!(
                "Cedar 2542. {} Sana 8731",
                word.chars().cycle().take(size).collect::<String>()
            );
            let mut r = input("chat", &url);
            r["value"] = json!(format!("{original}\n{task}"));
            let worker = thread::spawn(move || {
                let mut got = String::new();
                for _ in 0..100 {
                    let (s, req) = receive(&server, "POST /v1/chat/completions");
                    assert_eq!(
                        req["stream"], true,
                        "must transform originals, not working notes"
                    );
                    let prompt = field(&req["messages"][1], "content");
                    assert!(prompt.contains(task), "last-line instruction missing");
                    let excerpt = prompt.split_once("Source text:\n").expect("source").1;
                    assert!(!excerpt.is_empty());
                    got.push_str(excerpt);
                    let end = excerpt.contains("8731");
                    reply(s,"text/event-stream","data: {\"choices\":[{\"delta\":{\"content\":\"section\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n");
                    if end {
                        break;
                    }
                }
                got
            });
            let result = session.chat(&r, &Stop::default(), |_, _| {}, Instant::now());
            assert_eq!(worker.join().unwrap(), original);
            assert_eq!(result.unwrap()["incomplete"], false);
        }
    }
}
#[test]
fn long_paste_without_task_asks_first() {
    let (server, url) = listen();
    drop(server);
    let mut r = input("chat", &url);
    r["value"] = json!("Budget Cedar 4500. ".repeat(300));
    let out = custom(&url)
        .chat(&r, &Stop::default(), |_, _| {}, Instant::now())
        .unwrap();
    assert!(field(&out, "text").contains('?'));
}

#[test]
fn repetition_returns_incomplete() {
    let (server, url) = listen();
    let session = custom(&url);
    let req = input("chat", &url);
    let worker = thread::spawn(move || {
        let (s, _) = receive(&server, "POST /v1/chat/completions");
        let mut response =
            String::from("data: {\"choices\":[{\"delta\":{\"content\":\"ایک فائل ہے۔\"}}]}\n\n");
        response
            .push_str(&"data: {\"choices\":[{\"delta\":{\"content\":\" کوڑے\"}}]}\n\n".repeat(45));
        response.push_str(
            "data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n",
        );
        reply(s, "text/event-stream", &response);
    });
    let out = session
        .chat(&req, &Stop::default(), |_, _| {}, Instant::now())
        .unwrap();
    assert_eq!(out["incomplete"], true);
    assert!(field(&out, "text").starts_with("ایک فائل ہے۔"));
    assert!(field(&out, "text").matches("کوڑے").count() <= 1);
    worker.join().unwrap();
}
