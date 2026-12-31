pub mod math;
use crate::{intent,brain};
use std::sync::atomic::AtomicBool;
#[derive(Debug)]
pub struct Plan { pub task:Task, pub ms:u64, pub cached:bool }
#[derive(Debug)]
pub enum Task {Note(intent::Plan),Calculate{expression:String,result:i64,note:bool,save:bool}}

use std::{sync::{Mutex,atomic::Ordering},time::{Instant,Duration}};
// Cache only the last redacted calculator route while this review window remains open.
// No result, operand, note text, user approval or screenshot enters the cache.
static ROUTE:Mutex<Option<(String,String,Instant)>>=Mutex::new(None);
const ROUTES:&str=r#"root ::= ("yes" | "no") "\nsave=" ("yes" | "no") "|""#;
const DIGITS:&str=r#"root ::= " "? "-"? [0-9]{1,8} "|""#;
pub fn read_screen(n:i64,stop:impl Fn()->bool)->Result<String,String>{
    let answer=brain::classify("Repeat the exact number on the Calculator screen. Example: Display is 42 -> 42|",
        &format!("Display is {n}"),"Display is",DIGITS,stop)?;
    #[cfg(test)] println!("Display answer {answer:?}");
    Ok(answer.trim_start().to_string())
}
pub fn plan(command:&str,flag:&AtomicBool)->Result<Plan,String>{
    if !math::is_calc(command){
        let note=brain::plan(command,flag)?;
        return Ok(Plan{ms:note.ms,cached:false,task:Task::Note(note)})
    }
    let now=Instant::now();
    let stopped=||flag.load(Ordering::Acquire);
    let spec=math::parse(command)?;
    if stopped(){return Err("Cancelled".into())}
    let hit=ROUTE.lock().ok().and_then(|c|c.as_ref().filter(|(key,_,at)|*key==spec.instruction && at.elapsed()<Duration::from_secs(120)).map(|(_,answer,_)|answer.clone()));
    let cached=hit.is_some();
    let result=match hit{
        Some(old)=>old,
        None=>brain::classify("Read the multilingual instruction. MATH stands for arithmetic.\n1. notepad=yes if it mentions Notepad, نوٹ پیڈ or नोटपैड. Otherwise no.\n2. save=yes if it asks to save (save karo, محفوظ, सेव). Otherwise no.\nAnswer both questions.",
            &spec.instruction,"notepad=",ROUTES,stopped)?
    };
    if stopped(){return Err("Cancelled".into())}
    let expected=if spec.save{"yes\nsave=yes|"}else if spec.note{"yes\nsave=no|"}else{"no\nsave=no|"};
    #[cfg(test)] println!("Qwen class {result:?} expected {expected}");
    if result!=expected {return Err("Qwen could not confirm the destination. Try the Calculator or Calc to Note example.".into())}
    if !cached {if let Ok(mut cache)=ROUTE.lock(){*cache=Some((spec.instruction,result,Instant::now()));}}
    Ok(Plan{ms:now.elapsed().as_millis() as u64,cached,task:Task::Calculate{
        expression:spec.expression,result:spec.result,note:spec.note,save:spec.save}})
}
#[cfg(test)]mod tests{
    use super::*;
    #[test] fn cancellation_also_blocks_cached_plans(){
        assert!(plan("Calculate 123 + 42",&AtomicBool::new(true)).is_err());
    }
    #[test] fn screen_output_rejects_late_cancel(){
        assert!(matches!(read_screen(42,||true),Err(e) if e.contains("Cancelled")))
    }
}
