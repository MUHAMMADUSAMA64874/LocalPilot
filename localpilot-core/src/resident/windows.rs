//! Windows-only process ownership, loopback listener verification and local sensors.
use super::{Compute, Gpu, Sample};
use std::{
    ffi::c_void,
    os::windows::{
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
        process::{ChildExt, CommandExt},
    },
    process::{Child, Command, Stdio},
    ptr::{null, null_mut},
};
// The portable Windows GNU toolchain supplies these import libraries.
// Keep the small ABI surface separate from the supervisor's policy.
#[allow(non_snake_case, non_upper_case_globals, non_camel_case_types)]
mod sys {
    use std::ffi::c_void;
    type Handle = *mut c_void;
    pub type HMODULE = Handle;
    pub const ERROR_ALREADY_EXISTS: u32 = 183;
    pub const ERROR_INSUFFICIENT_BUFFER: u32 = 122;
    pub const AF_INET: u32 = 2;
    pub const TCP_TABLE_OWNER_PID_LISTENER: i32 = 3;
    pub const CREATE_NO_WINDOW: u32 = 0x08000000;
    pub const CREATE_SUSPENDED: u32 = 4;
    pub const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x2000;
    pub const JobObjectExtendedLimitInformation: i32 = 9;
    pub const BCRYPT_USE_SYSTEM_PREFERRED_RNG: u32 = 2;
    pub const LOAD_LIBRARY_SEARCH_SYSTEM32: u32 = 0x800;

    #[derive(Default)]
    #[repr(C)]
    pub struct SYSTEM_POWER_STATUS {
        pub ACLineStatus: u8,
        battery: [u8; 3],
        lifetime: [u32; 2],
    }

    #[derive(Default)]
    #[repr(C)]
    pub struct BasicLimit {
        time_limits: [i64; 2],
        pub LimitFlags: u32,
        working_set_limits: [usize; 2],
        active_processes: u32,
        affinity: usize,
        priority: u32,
        scheduling: u32,
    }

    #[derive(Default)]
    #[repr(C)]
    pub struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION {
        pub BasicLimitInformation: BasicLimit,
        io_counters: [u64; 6],
        memory_limits: [usize; 4],
    }

    #[repr(C)]
    pub struct MIB_TCPROW_OWNER_PID {
        state: u32,
        pub dwLocalAddr: u32,
        pub dwLocalPort: u32,
        remote: [u32; 2],
        pub dwOwningPid: u32,
    }

    #[link(name = "kernel32")]
    extern "system" {
        pub fn GetSystemPowerStatus(power: *mut SYSTEM_POWER_STATUS) -> i32;
        pub fn GetLastError() -> u32;
        pub fn CreateMutexW(security: *const c_void, owner: i32, name: *const u16) -> Handle;
        pub fn CreateJobObjectW(security: *const c_void, name: *const u16) -> Handle;
        pub fn AssignProcessToJobObject(job: Handle, process: Handle) -> i32;
        pub fn SetInformationJobObject(
            job: Handle,
            class: i32,
            data: *const c_void,
            len: u32,
        ) -> i32;
        pub fn ResumeThread(thread: Handle) -> u32;
        pub fn LoadLibraryExW(path: *const u16, file: Handle, flags: u32) -> HMODULE;
        pub fn FreeLibrary(lib: HMODULE) -> i32;
        pub fn GetProcAddress(
            lib: HMODULE,
            symbol: *const u8,
        ) -> Option<unsafe extern "system" fn() -> isize>;
    }
    #[link(name = "iphlpapi")]
    extern "system" {
        pub fn GetExtendedTcpTable(
            data: *mut c_void,
            size: *mut u32,
            sort: i32,
            af: u32,
            class: i32,
            reserved: u32,
        ) -> u32;
    }
    #[link(name = "bcrypt")]
    extern "system" {
        pub fn BCryptGenRandom(alg: Handle, out: *mut u8, len: u32, flags: u32) -> i32;
    }
}
use sys::*;

pub(super) fn api_key() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    // A null algorithm handle selects the system RNG with this flag.
    let status = unsafe {
        BCryptGenRandom(
            null_mut(),
            bytes.as_mut_ptr(),
            bytes.len() as u32,
            BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        )
    };
    if status != 0 {
        return Err("Windows could not issue a local session key".into());
    }
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

pub(super) struct ChildJob {
    child: Child,
    // Keep the non-inheritable handles alive until the child is reaped.
    _job: OwnedHandle,
    _slot: OwnedHandle,
}

impl ChildJob {
    pub fn spawn(mut command: Command, key: &str) -> Result<Self, String> {
        // Opening an existing mutex means another LocalPilot window already has a
        // built-in worker. The handle's lifetime is the lease, no thread owns it.
        let name: Vec<u16> = if cfg!(test) {
            "Local\\LocalPilot.BuiltIn.Mock.v1\0"
        } else {
            "Local\\LocalPilot.BuiltIn.v1\0"
        }
        .encode_utf16()
        .collect();
        let slot = unsafe { CreateMutexW(null(), 0, name.as_ptr()) };
        if slot.is_null() {
            return Err("Cannot reserve the built-in model slot".into());
        }
        let taken = unsafe { GetLastError() } == ERROR_ALREADY_EXISTS;
        let slot = unsafe { OwnedHandle::from_raw_handle(slot) };
        if taken {
            return Err("Another LocalPilot window is using the built-in model".into());
        }

        let job = unsafe { CreateJobObjectW(null(), null()) };
        if job.is_null() {
            return Err("Cannot create the model job".into());
        }
        let job = unsafe { OwnedHandle::from_raw_handle(job) };
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        let configured = unsafe {
            SetInformationJobObject(
                job.as_raw_handle(),
                JobObjectExtendedLimitInformation,
                (&raw const limits).cast(),
                size_of_val(&limits) as u32,
            )
        };
        if configured == 0 {
            return Err("Cannot protect the model job".into());
        }
        // Do not let the process execute any code outside the kill-on-close job.
        // Discard logs: llama.cpp may print configured arguments and prompt text.
        let child = command
            .env("LLAMA_API_KEY", key)
            .creation_flags(CREATE_NO_WINDOW | CREATE_SUSPENDED)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("Cannot start llama-server ({:?})", e.kind()))?;
        let worker = Self {
            child,
            _job: job,
            _slot: slot,
        };
        let assigned = unsafe {
            AssignProcessToJobObject(worker._job.as_raw_handle(), worker.child.as_raw_handle())
        };
        if assigned == 0
            || unsafe { ResumeThread(worker.child.main_thread_handle().as_raw_handle()) } != 1
        {
            return Err("Cannot start a protected model process".into());
        }
        Ok(worker)
    }

    pub fn pid(&self) -> u32 {
        self.child.id()
    }

    pub fn alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }
}

impl Drop for ChildJob {
    fn drop(&mut self) {
        // Also covers failed assignment while suspended. Reap before another
        // model can start, including when switching from GPU to CPU.
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

pub(super) fn owns_listener(pid: u32, port: u16) -> bool {
    // Check the Windows listener table before sending a bearer token. An
    // unrelated process could have claimed the port after the probe closed.
    let mut words = vec![0u32; 512];
    for _ in 0..3 {
        let mut size = (words.len() * size_of::<u32>()) as u32;
        let rc = unsafe {
            GetExtendedTcpTable(
                words.as_mut_ptr().cast(),
                &mut size,
                0,
                AF_INET,
                TCP_TABLE_OWNER_PID_LISTENER,
                0,
            )
        };
        if rc == ERROR_INSUFFICIENT_BUFFER && size <= 4 * 1024 * 1024 {
            words.resize((size as usize).div_ceil(4), 0);
            continue;
        }
        let n = words[0] as usize;
        let capacity = (words.len() - 1) * size_of::<u32>() / size_of::<MIB_TCPROW_OWNER_PID>();
        if rc != 0 || n > capacity {
            return false;
        }
        // MIB_TCPTABLE_OWNER_PID is a count followed by n rows of DWORDs.
        let rows = unsafe {
            std::slice::from_raw_parts(words[1..].as_ptr().cast::<MIB_TCPROW_OWNER_PID>(), n)
        };
        return rows.iter().any(|r| {
            r.dwOwningPid == pid
                && r.dwLocalAddr.to_ne_bytes() == [127, 0, 0, 1]
                && u16::from_be(r.dwLocalPort as u16) == port
        });
    }
    false
}

// NVML is supplied by the installed NVIDIA driver. Load it from System32
// only. The optional symbols below use NVML's C ABI, including the v1 memory
// layout. On unsupported systems we can still use the CPU.
struct Library(HMODULE);
impl Drop for Library {
    fn drop(&mut self) {
        unsafe {
            FreeLibrary(self.0);
        }
    }
}
#[repr(C)]
#[derive(Default)]
struct Memory {
    total: u64,
    free: u64,
    used: u64,
}
// nvmlProcessInfo_t for nvmlDeviceGetComputeRunningProcesses_v3. WDDM
// reports NVML_VALUE_NOT_AVAILABLE for memory. Only the PID matters.
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct ComputeProcess {
    pid: u32,
    used_gpu_memory: u64,
    gpu_instance_id: u32,
    compute_instance_id: u32,
}
type Device = *mut c_void;
type Processes = unsafe extern "C" fn(Device, *mut u32, *mut ComputeProcess) -> i32;
type Lifecycle = unsafe extern "C" fn() -> i32;
type DeviceCount = unsafe extern "C" fn(*mut u32) -> i32;
type Lookup = unsafe extern "C" fn(u32, *mut Device) -> i32;
type Temperature = unsafe extern "C" fn(Device, u32, *mut u32) -> i32;
type MemoryInfo = unsafe extern "C" fn(Device, *mut Memory) -> i32;

pub(super) struct Sensors {
    _lib: Library,
    shutdown: Lifecycle,
    temperature: Temperature,
    memory: MemoryInfo,
    processes: Option<Processes>,
    device: Device,
}

impl Sensors {
    pub fn open() -> Option<Self> {
        let dll: Vec<u16> = "nvml.dll\0".encode_utf16().collect();
        let handle =
            unsafe { LoadLibraryExW(dll.as_ptr(), null_mut(), LOAD_LIBRARY_SEARCH_SYSTEM32) };
        if handle.is_null() {
            return None;
        }
        let lib = Library(handle);
        macro_rules! load {
            ($name:literal, $ty:ty) => {{
                let f = unsafe { GetProcAddress(lib.0, concat!($name, "\0").as_ptr())? };
                // Each symbol is paired with the corresponding nvml.h signature.
                unsafe { std::mem::transmute::<unsafe extern "system" fn() -> isize, $ty>(f) }
            }};
        }
        let init = load!("nvmlInit_v2", Lifecycle);
        let count = load!("nvmlDeviceGetCount_v2", DeviceCount);
        let lookup = load!("nvmlDeviceGetHandleByIndex_v2", Lookup);
        let shutdown = load!("nvmlShutdown", Lifecycle);
        let temperature = load!("nvmlDeviceGetTemperature", Temperature);
        let memory = load!("nvmlDeviceGetMemoryInfo", MemoryInfo);
        let symbol = b"nvmlDeviceGetComputeRunningProcesses_v3\0";
        let processes = unsafe { GetProcAddress(lib.0, symbol.as_ptr()) }.map(|f| unsafe {
            std::mem::transmute::<unsafe extern "system" fn() -> isize, Processes>(f)
        });
        if unsafe { init() } != 0 {
            return None;
        }
        let mut sensors = Self {
            shutdown,
            temperature,
            memory,
            processes,
            _lib: lib,
            device: null_mut(),
        };
        // CUDA and NVML ordinal zero are unambiguous only with one GPU.
        let mut n = 0;
        if unsafe { count(&mut n) } != 0
            || n != 1
            || unsafe { lookup(0, &mut sensors.device) } != 0
            || sensors.device.is_null()
        {
            return None;
        }
        Some(sensors)
    }

    fn compute(&self) -> Compute {
        let Some(query) = self.processes else {
            return Compute::Unknown;
        };
        let mut entries = [ComputeProcess::default(); 16];
        let mut count = entries.len() as u32;
        let status = unsafe { query(self.device, &mut count, entries.as_mut_ptr()) };
        // A growing list, permission error, or unsupported query cannot prove
        // the GPU is free. Never ask for the other processes' handles or names.
        if status != 0 || count as usize > entries.len() {
            return Compute::Unknown;
        }
        match count {
            0 => Compute::Idle,
            1 if entries[0].pid != 0 => Compute::Only(entries[0].pid),
            _ => Compute::Shared,
        }
    }

    fn gpu(&self) -> Option<Gpu> {
        let mut temp = 0;
        let mut memory = Memory::default();
        if unsafe { (self.temperature)(self.device, 0, &mut temp) } != 0
            || unsafe { (self.memory)(self.device, &mut memory) } != 0
            || temp == 0
            || memory.total == 0
            || memory.free > memory.total
        {
            return None;
        }
        Some(Gpu {
            temp,
            free: memory.free >> 20,
            total: memory.total >> 20,
            compute: self.compute(),
        })
    }

    pub fn read(driver: Option<&Self>) -> Sample {
        let mut power = SYSTEM_POWER_STATUS::default();
        let ac = unsafe { GetSystemPowerStatus(&mut power) } != 0 && power.ACLineStatus == 1;
        Sample {
            ac,
            gpu: driver.and_then(Self::gpu),
        }
    }
}

impl Drop for Sensors {
    fn drop(&mut self) {
        unsafe {
            (self.shutdown)();
        }
    }
}
