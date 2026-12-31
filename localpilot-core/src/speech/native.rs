//! The small subset of sherpa-onnx 2.0.4's x64 C ABI used by the CPU workers.
//! Each DLL handle and every native object stays on its owning worker thread.
use std::{
    ffi::{c_char, c_void, CStr, CString},
    os::windows::{ffi::OsStrExt, fs::MetadataExt},
    path::{Path, PathBuf},
    ptr::null_mut,
    time::Instant,
};

use super::{Candidate, FRAME, RATE};

type Obj = *const c_void;
type Str = *const c_char;
type Module = *mut c_void;
type RawFn = unsafe extern "system" fn() -> isize;
type Destroy = unsafe extern "C" fn(Obj);

#[link(name = "kernel32")]
extern "system" {
    fn LoadLibraryExW(path: *const u16, file: Module, flags: u32) -> Module;
    fn GetProcAddress(lib: Module, symbol: *const u8) -> Option<RawFn>;
    fn FreeLibrary(lib: Module) -> i32;
}

struct Library(Module);
impl Drop for Library {
    fn drop(&mut self) {
        unsafe {
            FreeLibrary(self.0);
        }
    }
}

struct Handle {
    ptr: Obj,
    destroy: Destroy,
}
impl Handle {
    fn new(ptr: Obj, destroy: Destroy, error: &str) -> Result<Self, String> {
        if ptr.is_null() {
            Err(error.into())
        } else {
            Ok(Self { ptr, destroy })
        }
    }
}
impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            (self.destroy)(self.ptr);
        }
    }
}

fn asset(root: &Path, relative: &str, expected: u64) -> Result<PathBuf, String> {
    let mut path = root.to_owned();
    for part in Path::new(relative).iter() {
        path.push(part);
        let meta = path
            .symlink_metadata()
            .map_err(|_| format!("Missing {relative}"))?;
        if meta.file_attributes() & 0x400 != 0 {
            return Err("Refusing a redirected speech path".into());
        }
    }
    let meta = path
        .metadata()
        .map_err(|_| format!("Cannot open {relative}"))?;
    if !meta.is_file() || meta.len() != expected {
        return Err(format!("Incomplete speech asset: {relative}"));
    }
    Ok(path)
}

fn name(path: &Path) -> Result<CString, String> {
    CString::new(path.to_str().ok_or("Invalid model path")?)
        .map_err(|_| "Invalid model path".into())
}

macro_rules! load {
    ($lib:expr, $sym:literal, $ty:ty) => {{
        let ptr = unsafe { GetProcAddress($lib.0, concat!("SherpaOnnx", $sym, "\0").as_ptr()) }
            .ok_or("Incompatible sherpa-onnx C API")?;
        // Each symbol is pinned to the matching sherpa-onnx/c-api/c-api.h signature.
        unsafe { std::mem::transmute::<RawFn, $ty>(ptr) }
    }};
}

impl Library {
    fn open(root: &Path) -> Result<Self, String> {
        let folder = r"runtime\sherpa-onnx-2.0.4\Scripts";
        asset(root, &format!(r"{folder}\onnxruntime.dll"), 17_799_168)?;
        let dll = asset(root, &format!(r"{folder}\sherpa-onnx-c-api.dll"), 5_864_960)?;
        let path: Vec<_> = dll.as_os_str().encode_wide().chain([0]).collect();
        // Dependencies resolve only in the pinned DLL's folder and System32.
        let ptr = unsafe { LoadLibraryExW(path.as_ptr(), null_mut(), 0x100 | 0x800) };
        if ptr.is_null() {
            return Err("Could not load the local speech engine".into());
        }
        let lib = Self(ptr);
        let version = load!(lib, "GetVersionStr", unsafe extern "C" fn() -> Str);
        let text = unsafe { version() };
        if text.is_null() || unsafe { CStr::from_ptr(text) }.to_bytes() != b"2.0.4" {
            return Err("This speech engine requires sherpa-onnx 2.0.4".into());
        }
        Ok(lib)
    }
}

// Unused model configurations are zeroed. Sizes are the x64 layout of the
// bundled 2.0.4 header, including C padding. Do not reuse with another ABI.
#[repr(C)]
struct OfflineConfig {
    sample_rate: i32,
    feature_dim: i32,
    transducer_and_paraformer: [usize; 4],
    nemo_ctc_model: Str,
    whisper_and_tdnn: [usize; 7],
    tokens: Str,
    num_threads: i32,
    debug: i32,
    provider: Str,
    model_type: Str,
    remaining_models_and_lm: [usize; 51],
    decoding_method: Str,
    max_active_paths: i32,
    remaining_decoder_config: [usize; 10],
}

#[repr(C)]
struct Recognition {
    text: Str,
    timestamps: *const f32,
    count: i32,
    tokens: Str,
    tokens_arr: *const Str,
    json: Str,
    lang: Str,
    emotion: Str,
    event: Str,
    durations: *const f32,
    ys_log_probs: *const f32,
    segment_timestamps: *const f32,
    segment_durations: *const f32,
    segment_texts: Str,
    segment_texts_arr: *const Str,
    segment_count: i32,
}

#[repr(C)]
struct Silero {
    model: Str,
    threshold: f32,
    min_silence_duration: f32,
    min_speech_duration: f32,
    window_size: i32,
    max_speech_duration: f32,
}
#[repr(C)]
struct VadConfig {
    silero: Silero,
    sample_rate: i32,
    num_threads: i32,
    provider: Str,
    debug: i32,
    ten_vad: [usize; 4],
}

const _: () = {
    use std::mem::offset_of;
    assert!(size_of::<OfflineConfig>() == 640);
    assert!(offset_of!(OfflineConfig, nemo_ctc_model) == 40);
    assert!(offset_of!(OfflineConfig, tokens) == 104);
    assert!(offset_of!(OfflineConfig, model_type) == 128);
    assert!(offset_of!(OfflineConfig, decoding_method) == 544);
    assert!(size_of::<Recognition>() == 128);
    assert!(offset_of!(Recognition, ys_log_probs) == 80);
    assert!(size_of::<VadConfig>() == 88);
    assert!(offset_of!(VadConfig, provider) == 40);
};

type CreateRecognizer = unsafe extern "C" fn(*const OfflineConfig) -> Obj;
type CreateStream = unsafe extern "C" fn(Obj) -> Obj;
type Accept = unsafe extern "C" fn(Obj, i32, *const f32, i32);
type Decode = unsafe extern "C" fn(Obj, Obj);
type GetResult = unsafe extern "C" fn(Obj) -> Obj;

pub(super) struct Recognizer {
    handle: Handle,
    create: CreateStream,
    destroy: Destroy,
    accept: Accept,
    decode: Decode,
    result: GetResult,
    release: Destroy,
    lang: &'static str,
    _lib: Library, // Destroy recognizer before unloading the DLL.
}

impl Recognizer {
    pub fn open(root: &Path, lang: &'static str) -> Result<Self, String> {
        let folder = r"models\indic-asr-9721eb7";
        let size = match lang {
            "ur" => 197_585_089,
            "hi" => 197_595_593,
            _ => return Err("Unknown speech language".into()),
        };
        let model = name(&asset(
            root,
            &format!(r"{folder}\{lang}\model.int8.onnx"),
            size,
        )?)?;
        let tokens = name(&asset(root, &format!(r"{folder}\tokens.txt"), 67_605)?)?;
        let lib = Library::open(root)?;
        let create = load!(lib, "CreateOfflineRecognizer", CreateRecognizer);
        let destroy = load!(lib, "DestroyOfflineRecognizer", Destroy);
        let config = OfflineConfig {
            sample_rate: RATE as i32,
            feature_dim: 80,
            nemo_ctc_model: model.as_ptr(),
            tokens: tokens.as_ptr(),
            num_threads: 2,
            provider: c"cpu".as_ptr(),
            model_type: c"nemo_ctc".as_ptr(),
            decoding_method: c"greedy_search".as_ptr(),
            max_active_paths: 4,
            // This C structure contains only integers, floats and nullable pointers.
            ..unsafe { std::mem::zeroed() }
        };
        let handle = Handle::new(
            unsafe { create(&config) },
            destroy,
            "Cannot load IndicConformer",
        )?;
        Ok(Self {
            handle,
            lang,
            create: load!(lib, "CreateOfflineStream", CreateStream),
            destroy: load!(lib, "DestroyOfflineStream", Destroy),
            accept: load!(lib, "AcceptWaveformOffline", Accept),
            decode: load!(lib, "DecodeOfflineStream", Decode),
            result: load!(lib, "GetOfflineStreamResult", GetResult),
            release: load!(lib, "DestroyOfflineRecognizerResult", Destroy),
            _lib: lib,
        })
    }

    pub fn transcribe(&self, pcm: &[f32]) -> Result<Candidate, String> {
        let start = Instant::now();
        let stream = Handle::new(
            unsafe { (self.create)(self.handle.ptr) },
            self.destroy,
            "Unable to create an audio stream",
        )?;
        unsafe {
            (self.accept)(stream.ptr, RATE as i32, pcm.as_ptr(), pcm.len() as i32);
            (self.decode)(self.handle.ptr, stream.ptr);
        }
        let result = Handle::new(
            unsafe { (self.result)(stream.ptr) },
            self.release,
            "The speech engine did not return a transcript",
        )?;
        // The result owns both buffers. Copy while result and stream are live.
        let data = unsafe { &*result.ptr.cast::<Recognition>() };
        let text = if data.text.is_null() {
            String::new()
        } else {
            unsafe { CStr::from_ptr(data.text) }
                .to_str()
                .map_err(|_| "Invalid speech text")?
                .trim()
                .to_owned()
        };
        let score = if !data.ys_log_probs.is_null() && (1..=2048).contains(&data.count) {
            let scores =
                unsafe { std::slice::from_raw_parts(data.ys_log_probs, data.count as usize) };
            let mean = scores.iter().sum::<f32>() / data.count as f32;
            (mean.is_finite() && mean < 0.0).then_some(mean)
        } else {
            None
        };
        Ok(Candidate {
            text,
            score,
            lang: self.lang,
            elapsed: start.elapsed().as_millis() as u64,
        })
    }
}

type CreateVad = unsafe extern "C" fn(*const VadConfig, f32) -> Obj;
type VadAccept = unsafe extern "C" fn(Obj, *const f32, i32);
type VadCheck = unsafe extern "C" fn(Obj) -> i32;

pub(super) struct Detector {
    handle: Handle,
    accept: VadAccept,
    detected: VadCheck,
    empty: VadCheck,
    pop: Destroy,
    reset: Destroy,
    _lib: Library,
}

impl Detector {
    pub fn open(root: &Path) -> Result<Self, String> {
        let path = name(&asset(
            root,
            r"models\silero-vad-6.3\silero_vad.onnx",
            2_204_103,
        )?)?;
        let lib = Library::open(root)?;
        let create = load!(lib, "CreateVoiceActivityDetector", CreateVad);
        let destroy = load!(lib, "DestroyVoiceActivityDetector", Destroy);
        let config = VadConfig {
            silero: Silero {
                model: path.as_ptr(),
                threshold: 0.50,
                // Model hangover and 3 x 512-sample transport batches add
                // about 0.15 s to the silence threshold on the fixed fixtures.
                min_silence_duration: 0.45,
                min_speech_duration: 0.10,
                window_size: FRAME as i32,
                max_speech_duration: 45.0,
            },
            sample_rate: RATE as i32,
            provider: c"cpu".as_ptr(),
            num_threads: 1,
            debug: 0,
            ten_vad: [0; 4],
        };
        let handle = Handle::new(
            unsafe { create(&config, 60.0) },
            destroy,
            "Cannot load Silero VAD",
        )?;
        Ok(Self {
            handle,
            accept: load!(lib, "VoiceActivityDetectorAcceptWaveform", VadAccept),
            detected: load!(lib, "VoiceActivityDetectorDetected", VadCheck),
            empty: load!(lib, "VoiceActivityDetectorEmpty", VadCheck),
            pop: load!(lib, "VoiceActivityDetectorPop", Destroy),
            reset: load!(lib, "VoiceActivityDetectorReset", Destroy),
            _lib: lib,
        })
    }

    pub fn accept(&self, frame: &[f32; FRAME]) -> (bool, bool) {
        unsafe {
            (self.accept)(self.handle.ptr, frame.as_ptr(), FRAME as i32);
            let speech = (self.detected)(self.handle.ptr) != 0;
            let mut ended = false;
            while (self.empty)(self.handle.ptr) == 0 {
                ended = true;
                (self.pop)(self.handle.ptr);
            }
            (speech, ended)
        }
    }
    pub fn reset(&self) {
        unsafe {
            (self.reset)(self.handle.ptr);
        }
    }
}
