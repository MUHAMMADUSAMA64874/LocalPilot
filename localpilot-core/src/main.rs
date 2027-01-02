#![cfg_attr(not(test), windows_subsystem = "windows")]
mod guidance;
mod http;
mod providers;
mod resident;
mod speech;
mod suite;

enum Service {
    Chat(Providers),
    Voice(speech::Speech),
}

use http::Stop;
use providers::Providers;
use serde_json::{json, Value};
use std::{
    env,
    fs::{File, OpenOptions},
    io::{self, BufRead, BufReader, Read, Write},
    os::windows::fs::OpenOptionsExt,
    path::PathBuf,
    sync::{Arc, Mutex},
    thread,
};

type Channel = Arc<Mutex<File>>;
fn emit(ch: &Channel, msg: Value) -> io::Result<()> {
    let mut buf = serde_json::to_vec(&msg)?;
    buf.push(b'\n');
    ch.lock().unwrap().write_all(&buf)
}
fn pipe(id: &str, direction: &str, read: bool) -> io::Result<File> {
    // Identification only. Never let the pipe server impersonate this process.
    OpenOptions::new()
        .read(read)
        .write(!read)
        .security_qos_flags(0x10000)
        .open(format!(r"\\.\pipe\LocalPilot.{id}.{direction}"))
}
fn main() -> io::Result<()> {
    let id = env::args().nth(1).unwrap_or_default();
    if id.len() != 32 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(io::Error::other("Start from the LocalPilot shell"));
    }
    // Separate streams keep a blocking control read independent of token writes.
    let mut input = BufReader::new(pipe(&id, "commands", true)?);
    let out = Arc::new(Mutex::new(pipe(&id, "events", false)?));
    // The app may live anywhere. Its runtime folder marks the top.
    let root = env::current_exe()?
        .ancestors()
        .skip(1)
        .find(|p| p.join(r"runtime\llama-b13368").is_dir())
        .map(PathBuf::from)
        .ok_or_else(|| io::Error::other("The runtime folder is missing"))?;
    let svc = Arc::new(match env::args().nth(2).as_deref() {
        Some("voice") => Service::Voice(speech::Speech::new(root)),
        None => Service::Chat(Providers::new(root)),
        _ => return Err(io::Error::other("Unknown channel")),
    });
    let active = Arc::new(Mutex::new(None::<(u64, Arc<Stop>)>));
    let mut worker = None;
    loop {
        let mut line = String::new();
        if !matches!(
            input.by_ref().take(524289).read_line(&mut line),
            Ok(1..=524288)
        ) || !line.ends_with('\n')
        {
            break;
        }
        let Ok(req) = serde_json::from_str::<Value>(&line) else {
            break;
        };
        let Some(seq) = req["seq"].as_u64() else {
            break;
        };
        if req["op"] == "cancel" {
            if let Some((id, stop)) = active.lock().unwrap().as_ref() {
                if *id == seq {
                    stop.cancel()
                }
            }
            continue;
        }
        if req["op"] == "quit" {
            break;
        }
        let stop = Arc::new(Stop::default());
        {
            let mut slot = active.lock().unwrap();
            if slot.is_some() {
                emit(
                    &out,
                    json!({"seq":seq,"ok":false,"error":"Finish the current request first."}),
                )?;
                continue;
            }
            *slot = Some((seq, stop.clone()));
        }
        if let Some(job) = worker.take() {
            let _: thread::Result<()> = thread::JoinHandle::join(job);
        }
        let (out, svc, active) = (out.clone(), svc.clone(), active.clone());
        worker = Some(thread::spawn(move || {
            let res = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                let send = |event: &str, info: Value| {
                    if emit(&out, json!({"seq":seq,"event":event,"info":info})).is_err() {
                        stop.cancel()
                    }
                };
                if let Some(done) = providers::device(&req) {
                    return done;
                }
                match &*svc {
                    Service::Voice(v) => v.run(&req, &stop, send),
                    Service::Chat(c) => c.run(&req, &stop, send),
                }
            }))
            .unwrap_or_else(|_| Err("The local runtime stopped.".into()));
            let mut slot = active.lock().unwrap();
            let reply = match stop.check().and(res) {
                Ok(result) => json!({"seq":seq,"ok":true,"result":result}),
                Err(error) => json!({"seq":seq,"ok":false,"error":error}),
            };
            *slot = None;
            let _ = emit(&out, reply);
        }));
    }
    if let Some((_, stop)) = active.lock().unwrap().take() {
        stop.cancel()
    }
    if let Service::Chat(c) = &*svc {
        c.resident.stop();
    }
    if let Some(job) = worker {
        let _ = job.join();
    }
    Ok(())
}
