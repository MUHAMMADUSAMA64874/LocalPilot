//! In-process bridge for the visible LocalPilot Studio review. No arbitrary action API.
//! The host creates a preview on an MTA worker. Editing, closing or cancelling the
//! review calls lp_cancel. Only the explicit Run action submits its opaque ticket.
#[path = "phase1/guard.rs"] mod guard;
#[allow(dead_code)]
#[path = "phase1/windows.rs"] mod native;
#[path = "phase1/uia.rs"] mod uia;
#[path = "phase1/notepad.rs"] mod notepad;
#[path = "qwen/intent.rs"] mod intent;
#[path = "qwen/brain.rs"] mod brain;
#[path = "desktop/mod.rs"] mod desktop;
#[path = "desktop/screen.rs"] mod screen;
#[path = "desktop/calculator.rs"] mod calculator;

use desktop::{Plan, Task};
use guard::Result;
use std::sync::{Mutex, atomic::{AtomicBool, Ordering}};
use std::time::{Duration, Instant};

const TTL: Duration = Duration::from_secs(120);
const TICKET_BYTES: usize = 32;
const COMMAND_LIMIT: usize = 360;
static BUSY: Mutex<()> = Mutex::new(());
static REVIEW: Mutex<Option<Preview>> = Mutex::new(None);
static CANCEL: AtomicBool = AtomicBool::new(false);

// Keep the existing driver checks and additionally latch cancellation from WPF.
mod win {
    pub use crate::native::*;

    pub fn interrupted() -> bool {
        crate::CANCEL.load(std::sync::atomic::Ordering::Acquire) || crate::native::interrupted()
    }

    pub fn dispatch(batch: Vec<Input>) -> crate::guard::Result<u32> {
        if interrupted() { return Err("Cancelled before input".into()) }
        crate::native::dispatch(batch)
    }
}

#[link(name = "bcrypt")]
extern "system" {
    fn BCryptGenRandom(handle: usize, bytes: *mut u8, count: u32, flags: u32) -> i32;
}
#[link(name = "kernel32")]
extern "system" {
    fn CreateMutexW(attrs: usize, owned: i32, name: *const u16) -> isize;
    fn GetLastError() -> u32;
    fn CloseHandle(handle: isize) -> i32;
}

struct DesktopLock(isize);
impl DesktopLock {
    fn acquire() -> Result<Self> {
        // WPF already owns the process DPI configuration. Only acquire the same
        // named exclusion handle that win::init() in the legacy desktop app uses.
        let name: Vec<u16> = r"Local\LocalPilot_Notepad_Phase1".encode_utf16().chain([0]).collect();
        let handle = unsafe { CreateMutexW(0, 0, name.as_ptr()) };
        if handle == 0 { return Err("Could not lock the desktop operation.".into()) }
        let guard = Self(handle);
        if unsafe { GetLastError() } == 183 {
            return Err("Another LocalPilot desktop operation is active.".into())
        }
        Ok(guard)
    }
}
impl Drop for DesktopLock {
    fn drop(&mut self) { unsafe { CloseHandle(self.0); } }
}

fn ticket() -> Result<String> {
    let mut bytes = [0u8; TICKET_BYTES];
    // BCRYPT_USE_SYSTEM_PREFERRED_RNG.
    if unsafe { BCryptGenRandom(0, bytes.as_mut_ptr(), bytes.len() as u32, 2) } != 0 {
        return Err("Could not create a local preview ticket.".into())
    }
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

// Only two string fields contain variable text. All keys are fixed.
fn quote(value: &str) -> String {
    let mut out = String::from("\"");
    for ch in value.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\0'..='\u{1f}' | '\u{2028}' | '\u{2029}' => out.push_str(&format!("\\u{:04x}", ch as u32)),
            _ => out.push(ch),
        }
    }
    out.push('"');
    out
}

struct Preview {
    ticket: String,
    plan: Plan,
    at: Instant,
}

impl Preview {
    fn json(&self) -> Result<String> {
        let (kind, text, heading, save, note) = match &self.plan.task {
            Task::Note(n) => ("note", n.text.clone(), n.heading, n.save, true),
            Task::Calculate { expression, result, note, save } => {
                if *save && !*note { return Err("Calculator alone cannot save a file.".into()) }
                ("calculate", format!("{expression} = {result}"), false, *save, *note)
            }
        };
        if text.trim().is_empty() || text.encode_utf16().count() > 96 ||
            text.chars().any(|c| c.is_control() || matches!(c, '\u{2028}' | '\u{2029}')) {
            return Err("The preview must fit one line of up to 96 characters.".into())
        }
        Ok(format!(
            r#"{{"ticket":{},"kind":"{kind}","text":{},"heading":{heading},"save":{save},"note":{note},"ms":{}}}"#,
            quote(&self.ticket), quote(&text), self.plan.ms
        ))
    }

    fn authorize(slot: &mut Option<Self>, supplied: &str, now: Instant) -> Result<Self> {
        // Every attempt consumes the slot, including malformed and stale tickets.
        let item = slot.take().ok_or("No active preview. Analyze again.")?;
        if supplied != item.ticket || now.saturating_duration_since(item.at) >= TTL {
            return Err("Preview changed or expired. Analyze again.".into())
        }
        Ok(item)
    }
}

fn execute(run: &mut notepad::Run, plan: &Plan, stamp: u32) -> Result<()> {
    match &plan.task {
        Task::Note(note) => notepad::execute(run, note, stamp),
        Task::Calculate { expression, result, note, save } => {
            let backend = if cfg!(resident_core) { "resident" } else { "cpu" };
            run.record(&format!("APPROVED Calculator qwen35-4b {backend} plan_ms={} note={note} save={save}", plan.ms))?;
            let (text, last) = calculator::execute(run, expression, *result, stamp)?;
            if *note {
                run.record("TRANSFER verified result to new Notepad")?;
                notepad::execute(run, &intent::Plan { text, heading: false, save: *save, ms: plan.ms }, last)
            } else {
                run.record("PASS Calculator result checked. No note requested.")
            }
        }
    }
}

fn host_in_front() -> bool {
    let hwnd = win::foreground();
    hwnd != 0 && win::live(hwnd) && win::pid(hwnd) == std::process::id()
}

fn run_once(preview: Preview, capacity: usize) -> Result<String> {
    let _lock = DesktopLock::acquire()?;
    let _esc = win::Stop::arm()?;
    if !host_in_front() { return Err("Return to LocalPilot to approve a run.".into()) }
    let stamp = win::last()?;
    std::thread::sleep(Duration::from_millis(680));
    if win::interrupted() || !host_in_front() || win::last()? != stamp {
        return Err("Focus or input changed. No task was started.".into())
    }
    if preview.at.elapsed() >= TTL { return Err("Preview expired. Analyze again.".into()) }
    // Ui::new uses CoInitializeEx(COINIT_MULTITHREADED) and checks HRESULT.
    // The UIA interfaces never cross thread boundaries.
    let _ui = uia::Ui::new()?;
    let heading = matches!(&preview.plan.task, Task::Note(n) if n.heading);
    let mut run = notepad::Run::new(heading)?;
    let response = format!(r#"{{"folder":{}}}"#, quote(&run.folder.to_string_lossy()));
    if response.encode_utf16().count() >= capacity {
        return Err("Output buffer too small. No task was started.".into())
    }
    if let Err(reason) = execute(&mut run, &preview.plan, stamp) {
        let _ = run.record(&format!("STOP {reason}"));
        return Err(format!("{reason} No retry. Check {}", run.folder.display()))
    }
    Ok(response)
}

fn require_idle() -> Result<std::sync::MutexGuard<'static, ()>> {
    BUSY.try_lock().map_err(|_| "LocalPilot is busy. Wait for the current operation.".into())
}

fn review() -> Result<std::sync::MutexGuard<'static, Option<Preview>>> {
    REVIEW.lock().map_err(|_| "Preview unavailable. Restart LocalPilot.".into())
}

/// SAFETY: The host passes a readable slice of exactly len UTF-16 code units.
unsafe fn read(ptr: *const u16, len: i32, max: usize) -> Result<String> {
    if ptr.is_null() || len <= 0 || len as usize > max {
        return Err("Invalid input length.".into())
    }
    let units = unsafe { std::slice::from_raw_parts(ptr, len as usize) };
    let input = String::from_utf16(units).map_err(|_| "Invalid UTF-16 input.")?;
    if input.trim().is_empty() || input.chars().any(|c| c.is_control()) {
        return Err("Enter a single non-empty command.".into())
    }
    Ok(input)
}

/// SAFETY: out points to capacity writable UTF-16 code units, including the terminator.
/// A negative length denotes plain error text. No partial JSON is returned.
unsafe fn reply(out: *mut u16, capacity: i32, op: impl FnOnce() -> Result<String>) -> i32 {
    if out.is_null() || capacity < 2 { return -1 }
    let room = capacity as usize - 1;
    let response = std::panic::catch_unwind(std::panic::AssertUnwindSafe(op));
    let (ok, text) = match response {
        Ok(Ok(json)) if json.encode_utf16().count() <= room => (true, json),
        Ok(Ok(_)) => (false, "Output buffer too small.".into()),
        Ok(Err(e)) => (false, e),
        Err(_) => (false, "LocalPilot stopped unexpectedly. Review before trying again.".into()),
    };
    let mut n = 0usize;
    for c in text.chars() {
        if c == '\0' || n + c.len_utf16() > room { break }
        for unit in c.encode_utf16(&mut [0; 2]) {
            unsafe { out.add(n).write(*unit); }
            n += 1;
        }
    }
    unsafe { out.add(n).write(0); }
    if ok { n as i32 } else { -(n.max(1) as i32) }
}

/// Register the host's local inference transport. The delegate must stay rooted
/// until replaced or cleared. Both inputs are NUL-terminated UTF-8. It writes
/// at most capacity bytes and returns their count only on complete success.
/// Errors, cancellation and incomplete generations must return a negative value.
#[cfg(resident_core)]
#[no_mangle]
pub extern "C" fn lp_set_inference(callback: Option<brain::Inference>) {
    brain::set_inference(callback);
}

/// # Safety
/// Input is len readable UTF-16 units. Output is cap writable units, NUL included.
/// Returns the positive JSON length or negative error length, excluding NUL.
#[no_mangle]
pub unsafe extern "C" fn lp_plan(command: *const u16, len: i32, out: *mut u16, cap: i32) -> i32 {
    unsafe {
        reply(out, cap, || {
            let _idle = require_idle()?;
            {
                let mut slot = review()?;
                *slot = None;
                CANCEL.store(false, Ordering::Release);
            }
            let input = read(command, len, COMMAND_LIMIT)?;
            let plan = desktop::plan(&input, &CANCEL)?;
            let item = Preview { ticket: ticket()?, plan, at: Instant::now() };
            let json = item.json()?;
            if json.encode_utf16().count() >= cap as usize {
                return Err("Output buffer too small. No preview was saved.".into())
            }
            let mut slot = review()?;
            if CANCEL.load(Ordering::Acquire) { return Err("Cancelled.".into()) }
            *slot = Some(item);
            Ok(json)
        })
    }
}

/// # Safety
/// Same UTF-16 buffer contract as lp_plan. Only the visible host's Run button
/// may supply the ticket. No plan, keystroke or command is accepted here.
#[no_mangle]
pub unsafe extern "C" fn lp_run(input: *const u16, len: i32, out: *mut u16, cap: i32) -> i32 {
    unsafe {
        reply(out, cap, || {
            let _idle = require_idle()?;
            let item = {
                let mut slot = review()?;
                let submitted = read(input, len, TICKET_BYTES * 2).unwrap_or_default();
                Preview::authorize(&mut slot, &submitted, Instant::now())?
            };
            if CANCEL.load(Ordering::Acquire) { return Err("Cancelled.".into()) }
            // Give Esc a private message queue. Reusing a pool thread could leave a
            // prior WM_HOTKEY latched on the next unrelated desktop operation.
            std::thread::Builder::new().name("localpilot-desktop".to_owned())
                .spawn(move || run_once(item, cap as usize))
                .map_err(|_| "Could not start desktop worker.")?
                .join().map_err(|_| "Desktop worker stopped unexpectedly. No retry.")?
        })
    }
}

#[no_mangle]
pub extern "C" fn lp_cancel() {
    CANCEL.store(true, Ordering::Release);
    if let Ok(mut slot) = REVIEW.lock() { *slot = None; }
}

#[cfg(test)]
mod studio_tests {
    use super::*;

    fn example() -> Preview {
        Preview {
            ticket: "ticket".into(),
            at: Instant::now(),
            plan: Plan {
                task: Task::Calculate {expression:"125 + 75".into(), result:200, note:true, save:true},
                ms:45, cached:false,
            },
        }
    }

    #[test]
    fn summary_matches_the_exact_plan() {
        let mut p = example();
        assert_eq!(p.json().unwrap(), r#"{"ticket":"ticket","kind":"calculate","text":"125 + 75 = 200","heading":false,"save":true,"note":true,"ms":45}"#);
        p.plan.task = Task::Note(intent::Plan{text:"سلام 🙂 \"hello\" \\".into(), heading:false, save:false, ms:45});
        let text = p.json().unwrap();
        assert!(text.contains(r#""text":"سلام 🙂 \"hello\" \\""#));
        assert_eq!(quote("a\nb\u{2028}"), r#""a\u000ab\u2028""#);
        p.plan.task = Task::Calculate {expression:"2 + 2".into(), result:4, note:false, save:true};
        assert!(p.json().is_err());
    }

    #[test]
    fn expired_or_mismatched_tickets_cannot_be_reused() {
        let now = Instant::now();
        let mut stale = example();
        stale.at = now;
        let mut old = Some(stale);
        assert!(Preview::authorize(&mut old, "ticket", now + TTL).is_err());
        assert!(old.is_none());
        let mut wrong = Some(example());
        assert!(Preview::authorize(&mut wrong, "forged", Instant::now()).is_err());
        assert!(Preview::authorize(&mut wrong, "ticket", Instant::now()).is_err());
        let mut good = Some(example());
        assert!(Preview::authorize(&mut good, "ticket", Instant::now()).is_ok());
        assert!(Preview::authorize(&mut good, "ticket", Instant::now()).is_err());
    }

    #[test]
    fn utf16_limits_and_no_truncated_success() {
        let units = [0xd800u16];
        assert!(unsafe {read(units.as_ptr(),1,1)}.is_err());
        assert!(unsafe {read(units.as_ptr(),2,1)}.is_err());
        let mut buffer = [123u16; 8];
        let n = unsafe {reply(buffer.as_mut_ptr(), 5, || Ok("🙂🙂".into()))};
        assert_eq!(n,4);
        assert_eq!(buffer[4],0);
        assert_eq!(buffer[5],123);
        let n = unsafe {reply(buffer.as_mut_ptr(), 2, || Ok("🙂".into()))};
        assert_eq!(n,-1);
        assert_eq!(buffer[1],0);
    }

    #[test]
    fn cancel_discards_the_review_and_bad_inputs_never_run() {
        *review().unwrap() = Some(example());
        lp_cancel();
        assert!(CANCEL.load(Ordering::Acquire));
        assert!(review().unwrap().is_none());
        let mut out = [0u16; 256];
        let bad = [45u16; 64];
        let n = unsafe {lp_run(bad.as_ptr(),64,out.as_mut_ptr(),256)};
        assert!(n < 0);
        assert_eq!(out[(-n) as usize],0);
        let n = unsafe {lp_plan(std::ptr::null(),1,out.as_mut_ptr(),256)};
        assert!(n < 0);
    }

    #[test]
    #[ignore = "Opt-in planning only. No desktop action is approved."]
    fn cpu_model_smoke() {
        for (input, expected) in [
            ("Calculator mein 125 + 75 karo aur result Notepad mein likho aur D drive par save karo",
             r#""kind":"calculate","text":"125 + 75 = 200","heading":false,"save":true,"note":true"#),
            ("نوٹ پیڈ کھولو، \"سلام دنیا\" لکھو اور ڈی ڈرائیو پر محفوظ کرو۔",
             r#""kind":"note","text":"سلام دنیا","heading":false,"save":true,"note":true"#),
        ] {
            let src: Vec<u16> = input.encode_utf16().collect();
            let mut out = [0u16;4096];
            let n = unsafe {lp_plan(src.as_ptr(),src.len() as i32,out.as_mut_ptr(),4096)};
            let text = String::from_utf16(&out[..n.unsigned_abs() as usize]).unwrap();
            assert!(n > 0 && text.contains(expected),"Plan failed: {}",if n<0 {text.as_str()} else {"Unexpected plan"});
            assert_eq!(review().unwrap().as_ref().unwrap().ticket.len(), TICKET_BYTES * 2);
            println!("PASS {expected}");
            lp_cancel();
            assert!(review().unwrap().is_none());
        }
    }
}
