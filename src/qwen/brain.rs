//! One short, constrained Qwen inference for the existing desktop review.
use crate::intent::{self,Plan};
use std::{path::PathBuf,sync::atomic::{AtomicBool,Ordering},time::{Duration,Instant}};
#[cfg(not(resident_core))]
use std::{
    fs::{self,OpenOptions},io::{Read,Write},process::{Child,Command,Stdio},
    os::windows::process::CommandExt,
    time::{SystemTime,UNIX_EPOCH},thread::sleep
};
// Resolve relative to this binary: a build in staging or target, or a shared copy.
// No fallback to a working directory, environment variable or unrelated install.
pub fn project()->Result<PathBuf,String>{
    let exe=std::env::current_exe().map_err(|_|"Cannot locate LocalPilot")?;
    let root=exe.ancestors().skip(1).find(|p|p.join(r"runtime\llama-b13368").is_dir()).ok_or("The LocalPilot runtime folder is missing")?;
    let raw=root.to_str().ok_or("Project path is not valid Unicode")?;
    if !root.canonicalize().is_ok_and(|p|p.to_string_lossy().eq_ignore_ascii_case(&format!(r"\\?\{raw}"))) {return Err("Use a normal LocalPilot folder on this PC".into())}
    Ok(root.to_owned())
}
#[cfg(not(resident_core))]
const MODEL:&str=r"models\qwen35\Qwen3.5-4B-Q4_K_M.gguf";
const SYSTEM:&str=r#"Read the multilingual instruction. NOTE stands for literal text.
1. heading=yes if the user asks for a heading, title, font size change or larger letters (font bara karo, bada, بڑا, बड़ा). Otherwise no.
2. save=yes if asked to save (محفوظ, सेव). Otherwise no.
Answer both questions."#;
const GRAMMAR:&str=r#"root ::= ("yes" | "no" | "unknown") "\nsave=" ("yes" | "no") "|""#;
const DEADLINE:Duration=Duration::from_secs(40);

#[cfg(not(resident_core))]
struct InputFile(PathBuf);
#[cfg(not(resident_core))]
impl Drop for InputFile{fn drop(&mut self){let _=fs::remove_file(&self.0);}}
#[cfg(not(resident_core))]
struct Worker(Child);
#[cfg(not(resident_core))]
impl Drop for Worker{
    fn drop(&mut self){
        if !matches!(self.0.try_wait(),Ok(Some(_))) {
            let _=self.0.kill();let _=self.0.wait();
        }
    }
}
fn completed(bytes:&[u8])->Result<String,String>{
    let raw=std::str::from_utf8(bytes).map_err(|_|"Invalid Qwen output")?;
    let result=raw.trim().strip_suffix("[end of text]").ok_or("Qwen did not complete the plan")?.trim();
    Ok(result.replace("\r\n","\n"))
}
fn parse(bytes:&[u8])->Result<&'static str,String>{
    let result=completed(bytes)?;
    match result.as_str(){
        "no\nsave=no|" => Ok("TYPE|"),
        "no\nsave=yes|" => Ok("SAVE|"),
        "yes\nsave=no|" => Ok("BIG|"),
        "yes\nsave=yes|" => Ok("TITLE|"),
        "unknown\nsave=no|"|"unknown\nsave=yes|"=>Ok("ASK|"),
        _=>Err(format!("Unexpected Qwen response ({} bytes, CR {}, LF {}, ESC {}). Nothing was run.",result.len(),
            result.matches('\r').count(),result.matches('\n').count(),result.matches('\u{1b}').count()))
    }
}
fn interrupted(stop:&impl Fn()->bool,start:Instant)->Result<(),String>{
    if stop(){return Err("Cancelled. Local Qwen stopped.".into())}
    if start.elapsed()>=DEADLINE{return Err("Qwen timed out. Nothing was run.".into())}
    Ok(())
}

pub fn plan(command:&str,cancel:&AtomicBool)->Result<Plan,String>{
    let start=Instant::now();
    let stopped=||cancel.load(Ordering::Acquire);
    interrupted(&stopped,start)?;
    let request=intent::prepare(command)?;
    let output=infer(SYSTEM,&request.instructions,"heading=",GRAMMAR,stopped)?;
    let code=parse(&output)?;
    intent::finish(request,code,start.elapsed().as_millis() as u64)
}

pub fn classify(system:&str,input:&str,prefix:&str,grammar:&str,stop:impl Fn()->bool)->Result<String,String>{
    completed(&infer(system,input,prefix,grammar,stop)?)
}
fn chat_prompt(system: &str, input: &str, prefix: &str) -> String {
    format!("<|im_start|>system\n{system}<|im_end|>\n<|im_start|>user\n{input}<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n{prefix}")
}

#[cfg(resident_core)]
pub type Inference = unsafe extern "C" fn(
    prompt: *const std::ffi::c_char,
    grammar: *const std::ffi::c_char,
    output: *mut u8,
    capacity: i32,
) -> i32;

#[cfg(resident_core)]
static INFERENCE: std::sync::Mutex<Option<Inference>> = std::sync::Mutex::new(None);

#[cfg(resident_core)]
pub fn set_inference(callback: Option<Inference>) {
    *INFERENCE.lock().unwrap_or_else(|p| p.into_inner()) = callback;
}

#[cfg(resident_core)]
fn infer(system:&str,input:&str,prefix:&str,grammar:&str,stop:impl Fn()->bool)->Result<Vec<u8>,String>{
    use std::ffi::CString;

    let start = Instant::now();
    interrupted(&stop, start)?;
    let prompt = CString::new(chat_prompt(system, input, prefix)).map_err(|_| "Invalid local prompt")?;
    let grammar = CString::new(grammar).map_err(|_| "Invalid local grammar")?;
    let mut buffer = [0u8; 240];
    let count = {
        // Hold the registration while the host is using the delegate. Unregister
        // waits for the last call before the host releases its managed reference.
        let registered = INFERENCE.lock().map_err(|_| "Local model unavailable")?;
        let callback = registered.as_ref().ok_or("Local model is not connected")?;
        interrupted(&stop, start)?;
        unsafe {
            callback(prompt.as_ptr(), grammar.as_ptr(), buffer.as_mut_ptr(), buffer.len() as i32)
        }
    };
    interrupted(&stop, start)?;
    if count <= 0 || count as usize > buffer.len() {
        return Err("Local model did not complete the plan. Nothing was run.".into());
    }
    let result = &buffer[..count as usize];
    let text = std::str::from_utf8(result).map_err(|_| "Invalid local model output")?;
    if text.contains('\0') || text.trim().is_empty() || text.contains("[end of text]") {
        return Err("Invalid local model output".into());
    }
    // The host reports success only for a completed generation. Keep the
    // existing CLI parser and all validation and approval checks unchanged.
    let mut completed = result.to_owned();
    completed.extend_from_slice(b" [end of text]");
    Ok(completed)
}

#[cfg(not(resident_core))]
fn infer(system:&str,input:&str,prefix:&str,grammar:&str,stop:impl Fn()->bool)->Result<Vec<u8>,String>{
    let start=Instant::now();
    interrupted(&stop,start)?;
    let root=project()?;
    let runtime=root.join(r"runtime\qwen-cpu");
    let model=root.join(MODEL);
    let tmp=root.join("tmp");
    if !matches!(fs::metadata(&model),Ok(meta) if meta.is_file() && meta.len()==3_032_091_584){
        return Err("Local Qwen 3.5 4B model missing or incomplete on D:".into())
    }
    if !tmp.canonicalize().is_ok_and(|p|p.to_string_lossy().eq_ignore_ascii_case(&format!(r"\\?\{}",tmp.display()))){
        return Err("Unexpected temporary path".into())
    }
    // Pass a private short-lived instruction file rather than a process argument.
    // The user-supplied literal has been replaced by NOTE already.
    let nonce=SystemTime::now().duration_since(UNIX_EPOCH).map_err(|_|"Clock")?.as_nanos();
    let path=tmp.join(format!("qwen-{}-{nonce}.prompt",std::process::id()));
    let mut out=OpenOptions::new().write(true).create_new(true).open(&path).map_err(|_|"Cannot reserve prompt")?;
    let prompt=InputFile(path);
    let chat=chat_prompt(system,input,prefix);
    let written=out.write_all(chat.as_bytes());drop(out);
    written.map_err(|_|"Could not prepare local prompt")?;
    let mut cmd=Command::new(runtime.join("llama-completion.exe"));
    for (key,_) in std::env::vars_os(){
        let k=key.to_string_lossy().to_ascii_uppercase();
        if k.starts_with("LLAMA_")||k.starts_with("GGML_"){cmd.env_remove(key);}
    }
    cmd.current_dir(&runtime).creation_flags(0x08000000)
        .env("TEMP",&tmp).env("TMP",&tmp).env("LLAMA_CACHE",&tmp).env("CUDA_VISIBLE_DEVICES","-1")
        .arg("--offline").arg("-m").arg(model)
        .args(["-ngl","0","-dev","none","-nkvo","--no-op-offload","-fa","off","--fit","off",
            "-c","512","-t","5","-tb","5","-n","14","-no-cnv","--no-escape","--no-warmup",
            "--no-display-prompt","--simple-io","--color","off","--log-colors","off","--temp","0","--seed","1103","--grammar",grammar,"-f"])
        .arg(&prompt.0).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    interrupted(&stop,start)?;
    let mut worker=Worker(cmd.spawn().map_err(|_|"Could not start project CPU worker")?);
    loop {
        interrupted(&stop,start)?;
        match worker.0.try_wait().map_err(|_|"Cannot check local Qwen process")?{
            Some(status) if !status.success()=>return Err("Local Qwen inference failed. Nothing was run.".into()),
            Some(_)=>break,
            None=>sleep(Duration::from_millis(45)),
        }
    }
    let mut output=Vec::new();
    worker.0.stdout.take().ok_or("Missing Qwen output")?.take(257)
        .read_to_end(&mut output).map_err(|_|"Cannot read Qwen response")?;
    drop(worker);drop(prompt);
    interrupted(&stop,start)?;
    if output.len()>256 {return Err("Qwen output limit reached".into())}
    Ok(output)
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test] fn reject_unknown_and_truncated_plans(){
        assert_eq!(parse(b"yes\r\nsave=yes| [end of text]\r\n\r\n").unwrap(),"TITLE|");
        for bad in ["TITLE","TITLE|","TITLE| unsafe [end of text]","TYPE|TYPE| [end of text]","SAVE| [end of text] extra","heading\nsave=yes","plain\nsave=no|more [end of text]",""] {
            assert!(parse(bad.as_bytes()).is_err());
        }
    }
    #[test] fn worker_has_an_abort_before_launch(){
        assert!(matches!(plan("Notepad mein Ali likho",&AtomicBool::new(true)),Err(s) if s.contains("Cancelled")));
    }
    #[cfg(resident_core)]
    #[test]
    fn resident_output_preserves_review_contract_and_rejects_failed_completions() {
        use std::ffi::{CStr, c_char};

        unsafe extern "C" fn fake(prompt: *const c_char, grammar: *const c_char,
                                  dst: *mut u8, cap: i32) -> i32 {
            let prompt = unsafe { CStr::from_ptr(prompt) }.to_string_lossy();
            let grammar = unsafe { CStr::from_ptr(grammar) }.to_bytes();
            if !prompt.starts_with("<|im_start|>system\n") || prompt.contains("SecretLiteral") {
                return -1;
            }
            let bytes: &[u8] = match grammar {
                b"negative" => return -1,
                b"zero" => return 0,
                b"overflow" => return cap + 1,
                b"bad utf8" => b"\xff",
                b"nul" => b"yes\0",
                b"sentinel" => b"yes [end of text]",
                b"display" if prompt.ends_with("Display is") => b" 42|",
                _ if grammar == GRAMMAR.as_bytes() && prompt.ends_with("heading=")
                    && prompt.contains("NOTE") => b"no\nsave=no|",
                _ => return -1,
            };
            if bytes.len() > cap as usize { return -1; }
            unsafe { std::ptr::copy_nonoverlapping(bytes.as_ptr(), dst, bytes.len()); }
            bytes.len() as i32
        }

        let flag = AtomicBool::new(false);
        crate::lp_set_inference(None);
        assert!(plan("Notepad mein \"SecretLiteral\" likho", &flag).is_err());
        crate::lp_set_inference(Some(fake));
        let note = plan("Notepad mein \"SecretLiteral\" likho", &flag).unwrap();
        assert_eq!(note.text, "SecretLiteral");
        assert!(!note.heading && !note.save);
        assert_eq!(parse(b"no\nsave=no| [end of text]").unwrap(), "TYPE|");
        let display = || classify("Repeat", "42", "Display is", "display", || false);
        assert_eq!(display().unwrap(), "42|");
        for bad in ["negative", "zero", "overflow", "bad utf8", "nul", "sentinel", "\0"] {
            assert!(classify("Read", "42", "Display is", bad, || false).is_err());
        }
        let calls = std::cell::Cell::new(0);
        let late_cancel = || { calls.set(calls.get() + 1); calls.get() == 3 };
        assert!(classify("Repeat", "42", "Display is", "display", late_cancel).is_err());
        crate::lp_set_inference(None);
        assert!(display().is_err());
    }
}
