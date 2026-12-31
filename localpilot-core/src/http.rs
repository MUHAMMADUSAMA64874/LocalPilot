//! The transport accepts only parsed loopback sockets. No DNS, proxies,
//! redirects or inherited credentials. Cancel closes the active stream.
use serde_json::Value;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{Shutdown, SocketAddr, TcpStream};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use std::time::{Duration, Instant};

#[derive(Default)]
pub struct Stop {
    pub flag: AtomicBool,
    socket: Mutex<Option<TcpStream>>,
}
impl Stop {
    pub fn cancel(&self) {
        self.flag.store(true, Ordering::Release);
        if let Some(stream) = self.socket.lock().unwrap().take() {
            let _ = stream.shutdown(Shutdown::Both);
        }
    }
    pub fn check(&self) -> Result<(), String> {
        if self.flag.load(Ordering::Acquire) {
            Err("Stopped.".into())
        } else {
            Ok(())
        }
    }
}

#[derive(Debug)]
pub struct Local {
    addr: SocketAddr,
    base: String,
    key: Option<String>,
}
impl Local {
    pub fn builtin(port: u16, key: String) -> Self {
        Self {
            addr: ([127, 0, 0, 1], port).into(),
            base: String::new(),
            key: Some(key),
        }
    }
    pub fn parse(url: &str) -> Result<Self, String> {
        let invalid="Use a local HTTP address such as http://127.0.0.1:8080/v1. Cloud addresses are disabled here.";
        let raw = url.trim().strip_prefix("http://").ok_or(invalid)?;
        let (authority, path) = raw.split_once('/').unwrap_or((raw, ""));
        let path = path.trim_end_matches('/');
        if raw.len() > 256
            || !path
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"/_.-~".contains(&b))
            || path.split('/').any(|s| matches!(s, "." | ".."))
        {
            return Err(invalid.into());
        }
        let host = authority.to_ascii_lowercase();
        let host = if host == "localhost" || host.starts_with("localhost:") {
            host.replacen("localhost", "127.0.0.1", 1)
        } else {
            host
        };
        let addr = host
            .parse::<SocketAddr>()
            .or_else(|_| host.parse().map(|ip| SocketAddr::new(ip, 80)))
            .map_err(|_| invalid)?;
        if !addr.ip().is_loopback() || addr.port() == 0 {
            return Err(invalid.into());
        }
        Ok(Self {
            addr,
            base: if path.is_empty() {
                "/v1".into()
            } else {
                format!("/{path}")
            },
            key: None,
        })
    }
    pub fn request(
        &self,
        path: &str,
        payload: Option<&Value>,
        stop: &Stop,
        mut event: impl FnMut(Value) -> Result<(), String>,
    ) -> Result<(), String> {
        stop.check()?;
        let probe = payload.is_none();
        let timeout = if probe {
            Duration::from_millis(950)
        } else {
            Duration::from_secs(320)
        };
        let until = Instant::now() + timeout;
        let mut conn = TcpStream::connect_timeout(&self.addr, Duration::from_millis(450))
            .map_err(|_| "Local server is offline.")?;
        conn.set_read_timeout(Some(timeout)).map_err(ioerr)?;
        conn.set_write_timeout(Some(Duration::from_secs(2)))
            .map_err(ioerr)?;
        *stop.socket.lock().unwrap() = Some(conn.try_clone().map_err(ioerr)?);
        stop.check()?;
        let content = payload.map(Value::to_string).unwrap_or_default();
        let method = if probe { "GET" } else { "POST" };
        let token = self
            .key
            .as_ref()
            .map(|s| format!("Authorization: Bearer {s}\r\n"))
            .unwrap_or_default();
        let base = if path == "/api/tags" { "" } else { &self.base };
        let request=format!("{method} {base}{path} HTTP/1.1\r\nHost: {}\r\n{token}Content-Type: application/json\r\nAccept: application/json, text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{content}",self.addr,content.len());
        conn.write_all(request.as_bytes()).map_err(ioerr)?;
        let result = read_response(conn, until, stop, &mut event);
        stop.socket.lock().unwrap().take();
        stop.check()?;
        result
    }
    pub fn json(&self, path: &str, payload: Option<&Value>, stop: &Stop) -> Result<Value, String> {
        let mut out = None;
        self.request(path, payload, stop, |value| {
            out = Some(value);
            Ok(())
        })?;
        out.ok_or_else(|| "Empty model response.".into())
    }
}
fn ioerr(_: io::Error) -> String {
    "Model connection closed or timed out.".into()
}
const LIMIT: usize = 1024 * 1024;
fn line(reader: &mut impl BufRead, max: usize) -> Result<String, String> {
    let mut s = String::new();
    let n = reader
        .take((max + 1) as u64)
        .read_line(&mut s)
        .map_err(ioerr)?;
    if n == 0 || n > max || !s.ends_with('\n') {
        return Err("Invalid HTTP framing.".into());
    }
    Ok(s.trim_end_matches(['\r', '\n']).into())
}

// On Windows, shutdown on a cloned socket may leave another thread's
// blocking recv pending until the server writes. Keep the read nonblocking,
// including reads of response headers, incomplete chunks and SSE frames.
struct Interruptible<'a> {
    socket: TcpStream,
    deadline: Instant,
    stop: &'a Stop,
}
impl Read for Interruptible<'_> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        loop {
            if self.stop.flag.load(Ordering::Acquire) {
                return Err(io::Error::other("Cancelled"));
            }
            if Instant::now() >= self.deadline {
                return Err(io::ErrorKind::TimedOut.into());
            }
            match self.socket.read(buf) {
                Err(e) if e.kind() == io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(8))
                }
                other => return other,
            }
        }
    }
}
fn read_response(
    stream: TcpStream,
    until: Instant,
    stop: &Stop,
    event: &mut impl FnMut(Value) -> Result<(), String>,
) -> Result<(), String> {
    stream.set_nonblocking(true).map_err(ioerr)?;
    let mut r = BufReader::new(Interruptible {
        socket: stream,
        deadline: until,
        stop,
    });
    let status = line(&mut r, 1024)?;
    match status.split_whitespace().nth(1) {
        Some("200") => {}
        Some("401" | "403") => return Err("This server requires its own credentials.".into()),
        _ => {
            return Err(
                "The local endpoint rejected the request. Check the model and API path.".into(),
            )
        }
    }
    let mut left = None;
    let mut chunks = false;
    let mut sse = false;
    let mut budget = 16384;
    loop {
        let h = line(&mut r, budget)?;
        if h.is_empty() {
            break;
        }
        budget = budget.saturating_sub(h.len() + 2);
        let (name, value) = h.split_once(':').ok_or("Invalid server header.")?;
        let value = value.trim().to_ascii_lowercase();
        match name.to_ascii_lowercase().as_str() {
            "content-length" if left.is_none() => {
                left = Some(
                    value
                        .parse::<usize>()
                        .map_err(|_| "Invalid content length.")?,
                )
            }
            "transfer-encoding" if value == "chunked" => chunks = true,
            "transfer-encoding" | "content-length" => {
                return Err("Unsupported response framing.".into())
            }
            "content-type" => sse = value.starts_with("text/event-stream"),
            _ => {}
        }
    }
    if chunks && left.is_some() {
        return Err("Ambiguous response framing.".into());
    }
    let mut buf = [0; 8192];
    let mut pending = Vec::new();
    let mut total = 0;
    let mut chunk = 0;
    let mut any = false;
    loop {
        stop.check()?;
        if Instant::now() >= until {
            return Err("Local model deadline exceeded.".into());
        }
        if chunks && chunk == 0 {
            let size = line(&mut r, 64)?;
            chunk = usize::from_str_radix(size.split(';').next().unwrap(), 16)
                .map_err(|_| "Invalid chunk size.")?;
            if chunk == 0 {
                break;
            }
        }
        let count = buf.len().min(if chunks {
            chunk
        } else {
            left.unwrap_or(usize::MAX)
        });
        if count == 0 {
            break;
        }
        let n = r.read(&mut buf[..count]).map_err(ioerr)?;
        if n == 0 {
            if chunks || left.is_some() {
                return Err("Incomplete model response.".into());
            }
            break;
        }
        total += n;
        if total > LIMIT {
            return Err("Model response too large.".into());
        }
        pending.extend_from_slice(&buf[..n]);
        if sse {
            while let Some(pos) = pending.iter().position(|b| *b == b'\n') {
                let bytes: Vec<_> = pending.drain(..=pos).collect();
                let entry = std::str::from_utf8(&bytes)
                    .map_err(|_| "Invalid response encoding.")?
                    .trim();
                if let Some(data) = entry.strip_prefix("data:") {
                    let data = data.trim();
                    if data == "[DONE]" {
                        return Ok(());
                    }
                    if !data.is_empty() {
                        event(serde_json::from_str(data).map_err(|_| "Invalid token response.")?)?;
                        any = true;
                    }
                }
            }
            if pending.len() > 65536 {
                return Err("Token event too large.".into());
            }
        }
        if let Some(rest) = left.as_mut() {
            *rest -= n;
        }
        if chunks {
            chunk -= n;
            if chunk == 0 && !line(&mut r, 2)?.is_empty() {
                return Err("Invalid chunk end.".into());
            }
        }
    }
    if !sse {
        event(serde_json::from_slice(&pending).map_err(|_| "Expected a JSON model response.")?)?
    } else if !any || !pending.is_empty() {
        return Err("Incomplete token stream.".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;
    #[test]
    fn loopback_only() {
        for uri in [
            "http://localhost:8080",
            "http://127.0.0.2:88/test/v1/",
            "http://[::1]:5000/v1",
        ] {
            assert!(Local::parse(uri).is_ok())
        }
        for uri in [
            "https://remote",
            "http://192.168.1.3",
            "http://localhost.evil",
            "http://example.com",
            "http://127.0.0.1@remote",
            "http://127.0.0.1/a/../b",
            "http://localhost:80/abc?key=4",
            "http://[::]",
            "http://127.0.0.1/\r\nInjected",
        ] {
            assert!(Local::parse(uri).is_err())
        }
    }
    fn mock(bytes: Vec<u8>) -> Local {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let local = Local::parse(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
        std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            // Consume all headers before closing. Closing with unread bytes
            // can reset the TCP connection and discard the response on Windows.
            let mut req = BufReader::new(&socket);
            while !line(&mut req, 2048).unwrap().is_empty() {}
            drop(req);
            for part in bytes.chunks(7) {
                if socket.write_all(part).is_err() {
                    break;
                }
            }
        });
        local
    }
    #[test]
    fn chunked_split_utf8_and_done() {
        let token = "data: {\"text\":\"سلام\"}\r\n\r\ndata: [DONE]\n\n";
        let mut bytes=b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\n\r\n".to_vec();
        for part in token.as_bytes().chunks(3) {
            bytes.extend_from_slice(format!("{:x}\r\n", part.len()).as_bytes());
            bytes.extend_from_slice(part);
            bytes.extend_from_slice(b"\r\n");
        }
        bytes.extend_from_slice(b"0\r\n\r\n");
        assert_eq!(
            mock(bytes).json("/x", None, &Stop::default()).unwrap()["text"],
            "سلام"
        )
    }
    #[test]
    fn no_redirect_or_truncation() {
        for head in [
            "302 Found\r\nLocation: https://example.org",
            "200 OK\r\nContent-Length: 100",
            "200 OK\r\nTransfer-Encoding: chunked\r\nContent-Length: 2",
        ] {
            assert!(mock(format!("HTTP/1.1 {head}\r\n\r\n{{}}").into_bytes())
                .json("/x", None, &Stop::default())
                .is_err())
        }
    }
}
