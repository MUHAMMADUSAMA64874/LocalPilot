//! One local, private llama-server, shared across requests. All state changes
//! apply only to a child we created. Existing providers are never managed here.
mod windows;

use self::windows::{api_key, owns_listener, ChildJob, Sensors};
use serde_json::{json, Value};
use std::{
    env,
    io::{BufRead, BufReader, Read, Write},
    net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream},
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
    process::Command,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc, Arc, Mutex, MutexGuard,
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};

const SERVER: &str = r"runtime\llama-b13368\llama-server.exe";
const MODEL: &str = r"models\qwen35\Qwen3.5-4B-Q4_K_M.gguf";
const REQUIRED_MIB: u64 = 4400; // Text only. No vision projector.
const HEADROOM_MIB: u64 = 256;
const HOT: &str = "Using CPU while GPU is at or above 80 C";
const CANCELLED: &str = "Cancelled";
pub const IDLE: Duration = Duration::from_secs(15 * 60);
const RESTING: &str = "Unloaded after 15 minutes without use";
const EXITED: &str = "The local model exited. The next request will restart it";

#[derive(Clone, Copy)]
enum Compute {
    Idle,
    Only(u32),
    Shared,
    Unknown,
}

#[derive(Clone, Copy)]
struct Gpu {
    compute: Compute,
    temp: u32,
    free: u64,
    total: u64,
}

#[derive(Clone, Copy, Default)]
struct Sample {
    ac: bool,
    gpu: Option<Gpu>,
}

impl Sample {
    fn hot(self) -> bool {
        self.gpu.is_some_and(|g| g.temp >= 80)
    }

    // Admission is stricter than stopping a reply already in progress.
    fn cpu_reason(self, owner: Option<u32>) -> Option<&'static str> {
        if self.hot() {
            return Some(HOT);
        }
        if !self.ac {
            return Some("On battery or AC power unknown");
        }
        let Some(g) = self.gpu else {
            return Some("GPU monitoring unavailable");
        };
        let floor = if owner.is_some() {
            HEADROOM_MIB
        } else {
            REQUIRED_MIB
        };
        match g.compute {
            Compute::Unknown => return Some("Cannot verify GPU availability"),
            Compute::Idle => {}
            Compute::Only(pid) if owner == Some(pid) => {}
            _ => return Some("Another process is using GPU compute"),
        }
        (g.free < floor).then_some("Low free VRAM")
    }

    fn stop_reason(self, owner: Option<u32>) -> Option<&'static str> {
        owner?; // GPU temperature and VRAM never invalidate a CPU reply.
        match self.gpu {
            Some(g) if g.temp >= 82 => Some("GPU stopped at thermal limit (82 C)"),
            Some(g) if g.free < HEADROOM_MIB => Some("GPU stopped at critical VRAM level"),
            _ if !self.ac => Some("On battery or AC power unknown"),
            None => Some("GPU monitoring unavailable"),
            Some(g) if matches!(g.compute, Compute::Unknown) => {
                Some("Cannot verify GPU availability")
            }
            _ => None,
        }
    }
}

// Intentionally no Debug or Serialize for this capability.
#[derive(Clone)]
pub struct Endpoint {
    pub port: u16,
    pub key: String,
    pub device: &'static str,
    pub pid: u32,
}

impl Endpoint {
    fn probe(&self, path: &str, auth: bool) -> Option<u16> {
        let address = SocketAddr::from((Ipv4Addr::LOCALHOST, self.port));
        let timeout = Duration::from_millis(200);
        let mut socket = TcpStream::connect_timeout(&address, timeout).ok()?;
        socket.set_read_timeout(Some(timeout)).ok()?;
        socket.set_write_timeout(Some(timeout)).ok()?;
        // Validate ownership after connecting, before sending any secret.
        if !owns_listener(self.pid, self.port) {
            return None;
        }
        let header = if auth {
            format!("Authorization: Bearer {}\r\n", self.key)
        } else {
            String::new()
        };
        write!(
            socket,
            "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\n{header}Connection: close\r\n\r\n",
            self.port
        )
        .ok()?;
        let mut line = String::new();
        BufReader::new(socket.take(256)).read_line(&mut line).ok()?;
        line.split_ascii_whitespace().nth(1)?.parse().ok()
    }

    fn healthy(&self) -> bool {
        self.probe("/health", false) == Some(200)
    }

    fn protected(&self) -> bool {
        self.probe("/v1/models", false) == Some(401) && self.probe("/v1/models", true) == Some(200)
    }
}

fn local_file(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let mut path = root.to_path_buf();
    for part in Path::new(relative).iter() {
        path.push(part);
        let metadata = path
            .symlink_metadata()
            .map_err(|_| format!("Missing {relative}"))?;
        if metadata.file_attributes() & 0x400 != 0 {
            return Err(format!(
                "Refusing a redirected local model path ({relative})"
            ));
        }
    }
    if !path.is_file() {
        return Err(format!("Missing {relative}"));
    }
    Ok(path)
}

fn server_command(root: &Path, port: u16, cuda: bool) -> Result<Command, String> {
    let exe = local_file(root, SERVER)?;
    let model = local_file(root, MODEL)?;
    let _ = std::fs::create_dir_all(root.join("tmp"));
    let mut cmd = Command::new(&exe);
    // No inherited LLAMA_ARG_*, cloud keys, tools, remote models or proxies.
    cmd.current_dir(exe.parent().unwrap());
    configure(&mut cmd, root, &model, port, cuda);
    Ok(cmd)
}

fn configure(cmd: &mut Command, root: &Path, model: &Path, port: u16, cuda: bool) {
    // Leave CPU capacity for voice detection and recognition.
    let threads = if cuda { "6" } else { "4" };
    cmd.env_clear();
    for var in ["SystemRoot", "WINDIR", "LOCALAPPDATA", "USERPROFILE"] {
        if let Some(value) = env::var_os(var) {
            cmd.env(var, value);
        }
    }
    cmd.env("TEMP", root.join("tmp"))
        .env("TMP", root.join("tmp"))
        .env("CUDA_VISIBLE_DEVICES", if cuda { "0" } else { "-1" })
        .args(["--host", "127.0.0.1", "--port"])
        .arg(port.to_string())
        .arg("-m")
        .arg(model)
        .args([
            "--alias",
            "localpilot",
            "--offline",
            "--log-disable",
            "--no-webui",
            "--no-slots",
            "--no-mmproj",
            "--fit",
            "off",
            "--cache-prompt",
            "-c",
            "4096",
            "-np",
            "1",
            // Chat and tasks start with different fixed texts. Each is read once, then kept.
            "--cache-ram",
            "640",
            "--no-cache-idle-slots",
            "-t",
            threads,
            "-tb",
            threads,
            "--reasoning",
            "off",
        ])
        .args(if cuda {
            // The Quadro b13368 probe hung during CUDA load with FA enabled.
            // Keep the known working mode until matched GPU trials complete.
            ["--device", "CUDA0", "-ngl", "99", "-fa", "off"]
        } else {
            ["--device", "none", "-ngl", "0", "-fa", "auto"]
        });
}

struct Worker {
    endpoint: Endpoint,
    job: ChildJob,
    ready: bool,
    // Once another compute user appears or the GPU gets hot, finish the
    // current stream and switch devices before admitting another message.
    next_cpu: Option<&'static str>,
}

impl Worker {
    fn cuda(&self) -> bool {
        self.endpoint.device == "cuda"
    }
    fn gpu_pid(&self) -> Option<u32> {
        self.cuda().then_some(self.endpoint.pid)
    }
}

#[derive(Default)]
struct State {
    worker: Option<Worker>,
    sample: Sample,
    samples: u64,
    starts: u64,
    last_stop: &'static str,
    retry_gpu: Option<Instant>,
    requests: u32,
    last_used: Option<Instant>,
}

impl State {
    fn discard(&mut self, reason: &'static str) {
        self.worker = None;
        self.last_stop = reason;
    }

    fn idle(&self, now: Instant) -> bool {
        self.requests == 0 && self.last_used.is_some_and(|t| now.duration_since(t) >= IDLE)
    }

    fn refresh(&mut self, sample: Sample) {
        self.sample = sample;
        self.samples = self.samples.wrapping_add(1);
        // About 4 GB goes back to other apps. The next question loads it again.
        if self.worker.is_some() && self.idle(Instant::now()) {
            self.discard(RESTING);
        }
        if let Some(worker) = &mut self.worker {
            if let Some(reason) = sample.stop_reason(worker.gpu_pid()) {
                self.discard(reason);
            } else if !worker.job.alive() {
                self.discard(EXITED);
            } else if worker.cuda() && worker.next_cpu.is_none() {
                worker.next_cpu = sample.cpu_reason(worker.gpu_pid());
            }
        }
    }

    fn cpu_reason(&self) -> Option<&'static str> {
        if let Some(reason) = self.worker.as_ref().and_then(|w| w.next_cpu) {
            return Some(reason);
        }
        let owner = self.worker.as_ref().and_then(Worker::gpu_pid);
        self.sample.cpu_reason(owner).or_else(|| {
            self.retry_gpu
                .filter(|time| Instant::now() < *time)
                .map(|_| "GPU startup failed. Using CPU for one minute")
        })
    }

    fn check(&self, pid: u32) -> Result<(), String> {
        match &self.worker {
            Some(w) if w.endpoint.pid == pid => {
                if let Some(reason) = w.next_cpu {
                    return Err(reason.into());
                }
                Ok(())
            }
            _ => Err(self.last_stop.into()),
        }
    }
}

pub struct Resident {
    root: PathBuf,
    state: Arc<Mutex<State>>,
    startup: Mutex<()>,
    epoch: AtomicU64,
    closing: Arc<AtomicBool>,
    monitor: Option<JoinHandle<()>>,
}

/// Holds the model in memory while a request runs, however long it takes.
pub struct Busy(Arc<Mutex<State>>);

impl Drop for Busy {
    fn drop(&mut self) {
        let mut state = self.0.lock().unwrap_or_else(|p| p.into_inner());
        state.requests -= 1;
        state.last_used = Some(Instant::now());
    }
}

struct Request<'a> {
    cancelled: &'a AtomicBool,
    epoch: u64,
}

impl Request<'_> {
    fn check(&self, current: &AtomicU64) -> Result<(), String> {
        if self.cancelled.load(Ordering::Acquire) || current.load(Ordering::Acquire) != self.epoch {
            return Err(CANCELLED.into());
        }
        Ok(())
    }
}

impl Resident {
    pub fn new(root: PathBuf) -> Self {
        let state = Arc::new(Mutex::new(State::default()));
        let closing = Arc::new(AtomicBool::new(false));
        let shared = Arc::clone(&state);
        let quit = Arc::clone(&closing);
        let (tx, rx) = mpsc::sync_channel(1);
        let monitor = thread::Builder::new()
            .name("local-model-guard".into())
            .spawn(move || {
                let sensors = Sensors::open();
                let mut first = Some(tx);
                while !quit.load(Ordering::Acquire) {
                    let sample = Sensors::read(sensors.as_ref());
                    shared
                        .lock()
                        .unwrap_or_else(|p| p.into_inner())
                        .refresh(sample);
                    if let Some(sender) = first.take() {
                        let _ = sender.send(());
                    }
                    thread::park_timeout(Duration::from_millis(300));
                }
            })
            .ok();
        let _ = rx.recv_timeout(Duration::from_millis(1000));
        Self {
            root,
            state,
            startup: Mutex::new(()),
            epoch: AtomicU64::new(0),
            closing,
            monitor,
        }
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|p| p.into_inner())
    }

    // Refresh at the request boundary as well as on the periodic guard. No
    // requests start on stale AC, thermal or compute-ownership information.
    fn refresh_now(&self, request: &Request<'_>) -> Result<(), String> {
        let Some(monitor) = &self.monitor else {
            return Ok(());
        };
        let previous = self.state().samples;
        monitor.thread().unpark();
        let deadline = Instant::now() + Duration::from_secs(1);
        while self.state().samples == previous {
            request.check(&self.epoch)?;
            if monitor.is_finished() || Instant::now() >= deadline {
                self.stop();
                return Err("Local model monitoring unavailable".into());
            }
            thread::sleep(Duration::from_millis(2));
        }
        Ok(())
    }

    pub fn status(&self) -> Value {
        let state = self.state();
        let worker = state.worker.as_ref();
        let gpu = state.sample.gpu;
        let loaded = worker.is_some_and(Worker::cuda);
        let reason = if worker.is_none() && !state.last_stop.is_empty() {
            state.last_stop
        } else {
            state.cpu_reason().unwrap_or("GPU available")
        };
        json!({
            "running": worker.is_some(),
            "ready": worker.is_some_and(|w| w.ready && w.next_cpu.is_none()),
            "device": worker.map(|w| w.endpoint.device),
            "pid": worker.map(|w| w.endpoint.pid),
            "ac": state.sample.ac,
            "gpu": gpu.is_some(),
            "gpuTempC": gpu.map(|g| g.temp),
            "freeMiB": gpu.map(|g| g.free),
            "totalMiB": gpu.map(|g| g.total),
            "requiredMiB": REQUIRED_MIB,
            "fits": loaded || gpu.is_some_and(|g| g.free >= REQUIRED_MIB),
            "reason": reason,
            "starts": state.starts
        })
    }

    pub fn busy(&self) -> Busy {
        self.state().requests += 1;
        Busy(Arc::clone(&self.state))
    }

    pub fn stop(&self) {
        let mut state = self.state();
        self.epoch.fetch_add(1, Ordering::AcqRel);
        state.discard("");
        state.retry_gpu = None;
    }

    pub fn ensure(&self, cancel: &AtomicBool) -> Result<Endpoint, String> {
        self.ensure_with(cancel, server_command)
    }

    fn ensure_with(
        &self,
        cancel: &AtomicBool,
        command: fn(&Path, u16, bool) -> Result<Command, String>,
    ) -> Result<Endpoint, String> {
        let request = Request {
            cancelled: cancel,
            epoch: self.epoch.load(Ordering::Acquire),
        };
        request.check(&self.epoch)?;
        let _lock = self
            .startup
            .try_lock()
            .map_err(|_| "Local model startup in progress")?;
        self.refresh_now(&request)?;
        let current = {
            let state = self.state();
            let cuda = state.cpu_reason().is_none();
            state
                .worker
                .as_ref()
                .filter(|w| w.ready && w.cuda() == cuda)
                .map(|w| w.endpoint.clone())
        };
        if let Some(endpoint) = current {
            if endpoint.healthy() {
                request.check(&self.epoch)?;
                // A guard sample may have arrived during the health probe.
                if self.state().check(endpoint.pid).is_ok() {
                    return Ok(endpoint);
                }
            }
        }
        // Reap a dead, unhealthy or no-longer-appropriate worker first.
        // Retry only before a request has been submitted, never replay a stream.
        let cuda = {
            let mut state = self.state();
            request.check(&self.epoch)?;
            let cuda = state.cpu_reason().is_none();
            state.discard("");
            cuda
        };
        let result = self.start(&request, cuda, command);
        if cuda && result.is_err() {
            request.check(&self.epoch)?;
            let mut state = self.state();
            state.retry_gpu = Some(Instant::now() + Duration::from_secs(60));
            drop(state);
            return self.start(&request, false, command);
        }
        result
    }

    fn start(
        &self,
        request: &Request<'_>,
        cuda: bool,
        command: fn(&Path, u16, bool) -> Result<Command, String>,
    ) -> Result<Endpoint, String> {
        let listener =
            TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(|_| "No free loopback port")?;
        let port = listener
            .local_addr()
            .map_err(|_| "Missing loopback port")?
            .port();
        let cmd = command(&self.root, port, cuda)?;
        let key = api_key()?;
        if cuda {
            self.refresh_now(request)?;
        }
        let endpoint = {
            let mut state = self.state();
            request.check(&self.epoch)?;
            if cuda {
                if let Some(reason) = state.cpu_reason() {
                    return Err(reason.into());
                }
            }
            drop(listener);
            let job = ChildJob::spawn(cmd, &key)?;
            let endpoint = Endpoint {
                key,
                port,
                pid: job.pid(),
                device: if cuda { "cuda" } else { "cpu" },
            };
            state.worker = Some(Worker {
                endpoint: endpoint.clone(),
                job,
                ready: false,
                next_cpu: None,
            });
            state.starts += 1;
            endpoint
        };
        let ready = self.wait_ready(request, &endpoint);
        let mut state = self.state();
        request
            .check(&self.epoch)
            .and(ready)
            .and_then(|_| state.check(endpoint.pid))
            .inspect_err(|_| {
                if state
                    .worker
                    .as_ref()
                    .is_some_and(|w| w.endpoint.pid == endpoint.pid)
                {
                    state.discard("Startup interrupted");
                }
            })?;
        if let Some(worker) = &mut state.worker {
            worker.ready = true;
        }
        Ok(endpoint)
    }

    fn wait_ready(&self, request: &Request<'_>, endpoint: &Endpoint) -> Result<(), String> {
        // A first CUDA launch or a slow disk can need more than a minute.
        // Cancellation, health and thermal checks keep polling.
        let deadline = Instant::now() + Duration::from_secs(120);
        while Instant::now() < deadline {
            request.check(&self.epoch)?;
            self.state().check(endpoint.pid)?;
            if endpoint.healthy() {
                request.check(&self.epoch)?;
                if !endpoint.protected() {
                    return Err("Local model authentication failed".into());
                }
                return Ok(());
            }
            thread::sleep(Duration::from_millis(40));
        }
        Err("Local model startup timed out".into())
    }
}

impl Drop for Resident {
    fn drop(&mut self) {
        self.closing.store(true, Ordering::Release);
        self.stop();
        if let Some(monitor) = self.monitor.take() {
            monitor.thread().unpark();
            let _ = monitor.join();
        }
    }
}

#[cfg(test)]
mod tests;
