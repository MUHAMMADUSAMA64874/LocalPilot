//! CPU speech service. The host explicitly selects these experimental ASR
//! models. No microphone, network access, disk recordings or command dispatch.
mod native;
#[cfg(test)]
mod tests;

use crate::http::Stop;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use native::{Detector, Recognizer};
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver, RecvTimeoutError, SyncSender},
        Arc, Mutex,
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};

const FRAME: usize = 512;
const RATE: usize = 16_000;
const MAX_SAMPLES: usize = RATE * 9;

fn samples(req: &Value) -> Result<Arc<[f32]>, String> {
    let data = req["pcm"].as_str().ok_or("Missing speech audio")?;
    if data.is_empty() || data.len() > (MAX_SAMPLES * 2).div_ceil(3) * 4 {
        return Err("Expected up to nine seconds of PCM16 audio".into());
    }
    let raw = STANDARD.decode(data).map_err(|_| "Invalid speech audio")?;
    if raw.len() % 2 != 0 || raw.len() > MAX_SAMPLES * 2 {
        return Err("Expected complete PCM16 samples".into());
    }
    Ok(raw
        .chunks_exact(2)
        .map(|v| i16::from_le_bytes([v[0], v[1]]) as f32 / 32768.0)
        .collect())
}

struct Candidate {
    text: String,
    lang: &'static str,
    elapsed: u64,
    score: Option<f32>,
}

impl Candidate {
    fn json(&self) -> Value {
        json!({"text":self.text, "language":self.lang, "elapsedMs":self.elapsed,
               "meanTokenLogProbability":self.score})
    }
}

fn choose<'a>(first: &'a Candidate, second: &'a Candidate, preferred: &str) -> &'a Candidate {
    // Only use comparable evidence when it exists. NeMo CTC can omit token
    // scores entirely. Return both transcripts and use a deterministic tie-break.
    match (
        first.text.is_empty(),
        second.text.is_empty(),
        first.score,
        second.score,
    ) {
        (true, false, _, _) => second,
        (false, true, _, _) => first,
        (_, _, Some(a), Some(b)) if a != b => {
            if a > b {
                first
            } else {
                second
            }
        }
        _ if second.lang == preferred => second,
        _ => first,
    }
}

struct Activity {
    detector: Detector,
    partial: Vec<f32>,
    history: VecDeque<[f32; FRAME]>,
    processed: usize,
    detected: bool,
}

impl Activity {
    fn new(detector: Detector) -> Self {
        Self {
            detector,
            partial: Vec::new(),
            history: VecDeque::new(),
            processed: 0,
            detected: false,
        }
    }
    fn reset(&mut self) {
        self.detector.reset();
        self.partial.clear();
        self.history.clear();
        self.processed = 0;
        self.detected = false;
    }
    fn accept(&mut self, input: &[f32]) -> Value {
        self.partial.extend_from_slice(input);
        // A 10 ms WASAPI packet carries 160 samples. Preserve the previous
        // decision until Silero receives all 512 samples for the next frame.
        let mut speech = self.partial.len() < FRAME && self.detected;
        let mut ended = false;
        let count = self.partial.len() / FRAME;
        for window in self.partial.chunks_exact(FRAME) {
            // Bound the native detector's circular buffer without creating an
            // artificial turn ending. Replay the last 1.5 s to recover context.
            if self.processed >= RATE * 30 {
                self.detector.reset();
                for old in &self.history {
                    self.detector.accept(old);
                }
                self.processed = self.history.len() * FRAME;
            }
            let frame: &[f32; FRAME] = window.try_into().unwrap();
            let (active, endpoint) = self.detector.accept(frame);
            self.detected = active;
            speech |= active;
            ended |= endpoint;
            self.processed += FRAME;
            if self.history.len() == 48 {
                self.history.pop_front();
            }
            self.history.push_back(*frame);
        }
        self.partial.drain(..count * FRAME);
        json!({"speech":speech,"ended":ended})
    }
}

enum Engine {
    Asr(Recognizer),
    Vad(Activity),
}
enum Output {
    Transcript(Candidate),
    Activity(Value),
}
type ResultFrame = Result<Output, String>;

impl Engine {
    fn open(root: &Path, role: &'static str) -> Result<Self, String> {
        if role == "vad" {
            Ok(Self::Vad(Activity::new(Detector::open(root)?)))
        } else {
            Ok(Self::Asr(Recognizer::open(root, role)?))
        }
    }
    fn run(&mut self, pcm: &[f32]) -> ResultFrame {
        match self {
            Self::Asr(model) => model.transcribe(pcm).map(Output::Transcript),
            Self::Vad(detector) if pcm.is_empty() => {
                detector.reset();
                Ok(Output::Activity(json!({"speech":false,"ended":false})))
            }
            Self::Vad(detector) => Ok(Output::Activity(detector.accept(pcm))),
        }
    }
}

struct Work {
    pcm: Arc<[f32]>,
    cancelled: Arc<AtomicBool>,
    result: SyncSender<ResultFrame>,
}

struct Pending {
    result: Receiver<ResultFrame>,
    cancelled: Arc<AtomicBool>,
}

impl Pending {
    fn wait(self, stop: &Stop) -> ResultFrame {
        loop {
            stop.check()?;
            match self.result.recv_timeout(Duration::from_millis(10)) {
                Ok(value) => {
                    stop.check()?;
                    return value;
                }
                Err(RecvTimeoutError::Timeout) => continue,
                Err(RecvTimeoutError::Disconnected) => return Err("Speech worker closed".into()),
            }
        }
    }
    fn candidate(self, stop: &Stop) -> Result<Candidate, String> {
        match self.wait(stop)? {
            Output::Transcript(result) => Ok(result),
            _ => Err("Missing speech result".into()),
        }
    }
}
impl Drop for Pending {
    fn drop(&mut self) {
        self.cancelled.store(true, Ordering::Release);
    }
}

// One native owner per model, created only on demand. An already-running
// synchronous ONNX call may finish after cancellation. Its output is discarded.
struct Lane {
    root: PathBuf,
    role: &'static str,
    worker: Mutex<Option<(SyncSender<Work>, JoinHandle<()>)>>,
}

impl Lane {
    fn new(root: &Path, role: &'static str) -> Self {
        Self {
            root: root.to_owned(),
            role,
            worker: Mutex::new(None),
        }
    }
    fn submit(&self, pcm: Arc<[f32]>) -> Result<Pending, String> {
        let mut state = self
            .worker
            .lock()
            .map_err(|_| "Speech worker unavailable")?;
        if state
            .as_ref()
            .is_none_or(|(_, handle)| handle.is_finished())
        {
            let (tx, rx) = mpsc::sync_channel::<Work>(1);
            let role = self.role;
            let root = self.root.clone();
            let handle = thread::Builder::new()
                .name(format!("speech-{role}"))
                .spawn(move || {
                    let mut engine = None;
                    loop {
                        let task = match rx.recv_timeout(crate::resident::IDLE) {
                            Ok(task) => task,
                            // Give the memory back. The next recording loads it again.
                            Err(RecvTimeoutError::Timeout) => {
                                engine = None;
                                continue;
                            }
                            Err(RecvTimeoutError::Disconnected) => break,
                        };
                        if task.cancelled.load(Ordering::Acquire) {
                            continue;
                        }
                        if engine.is_none() {
                            match Engine::open(&root, role) {
                                Ok(model) => engine = Some(model),
                                Err(err) => {
                                    let _ = task.result.send(Err(err));
                                    continue;
                                }
                            }
                        }
                        if !task.cancelled.load(Ordering::Acquire) {
                            let output = engine.as_mut().unwrap().run(&task.pcm);
                            let _ = task.result.send(output);
                        }
                    }
                })
                .map_err(|_| "Could not start speech worker")?;
            *state = Some((tx, handle));
        }
        let (tx, result) = mpsc::sync_channel(1);
        let cancelled = Arc::new(AtomicBool::new(false));
        let task = Work {
            pcm,
            result: tx,
            cancelled: cancelled.clone(),
        };
        state
            .as_ref()
            .unwrap()
            .0
            .try_send(task)
            .map_err(|_| "Speech worker is busy")?;
        Ok(Pending { result, cancelled })
    }
}

impl Drop for Lane {
    fn drop(&mut self) {
        if let Some((tx, handle)) = self
            .worker
            .get_mut()
            .unwrap_or_else(|p| p.into_inner())
            .take()
        {
            drop(tx);
            let _ = handle.join();
        }
    }
}

pub struct Speech {
    ur: Lane,
    hi: Lane,
    vad: Lane,
}
impl Speech {
    pub fn new(root: PathBuf) -> Self {
        Self {
            ur: Lane::new(&root, "ur"),
            hi: Lane::new(&root, "hi"),
            vad: Lane::new(&root, "vad"),
        }
    }

    pub fn run(
        &self,
        req: &Value,
        stop: &Stop,
        _send: impl Fn(&str, Value),
    ) -> Result<Value, String> {
        let start = Instant::now();
        stop.check()?;
        match req["op"].as_str() {
            Some("vad" | "vadReset") => {
                let pcm = if req["op"] == "vadReset" {
                    Arc::from([])
                } else {
                    samples(req)?
                };
                match self.vad.submit(pcm)?.wait(stop)? {
                    Output::Activity(value) => Ok(value),
                    _ => Err("Missing activity result".into()),
                }
            }
            Some("asr") => {
                let pcm = samples(req)?;
                if pcm.len() < RATE / 10 {
                    return Err("Audio is too short for recognition".into());
                }
                let lang = req["language"].as_str().unwrap_or("");
                let mut candidates = Vec::new();
                match lang {
                    "ur" => candidates.push(self.ur.submit(pcm)?.candidate(stop)?),
                    "hi" => candidates.push(self.hi.submit(pcm)?.candidate(stop)?),
                    "both" => {
                        let ur = self.ur.submit(pcm.clone())?;
                        let hi = self.hi.submit(pcm)?;
                        candidates.push(ur.candidate(stop)?);
                        candidates.push(hi.candidate(stop)?);
                    }
                    _ => return Err("Choose ur, hi or both".into()),
                }
                let selected = match &candidates[..] {
                    [first, second] => {
                        choose(first, second, req["preferred"].as_str().unwrap_or("ur"))
                    }
                    _ => &candidates[0],
                };
                stop.check()?;
                Ok(json!({"text":selected.text,"language":selected.lang,
                    "elapsedMs":start.elapsed().as_millis() as u64,
                    "candidates":candidates.iter().map(Candidate::json).collect::<Vec<_>>() }))
            }
            _ => Err("Unknown speech request".into()),
        }
    }
}
