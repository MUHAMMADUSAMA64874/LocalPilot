//! Windows ABI surface for scoped desktop actions. x64 only.
#![allow(non_snake_case)]
use crate::guard::{normalize, Once, Result};
use std::{ffi::c_void, mem::size_of, time::Duration, thread::sleep};

pub type H=isize;
#[repr(C)]
#[derive(Copy,Clone,Default,PartialEq,Eq,Debug)]
pub struct Point{pub x:i32,pub y:i32}
#[repr(C)]
#[derive(Copy,Clone,Default,PartialEq,Eq,Debug)]
pub struct Rect{pub l:i32,pub t:i32,pub r:i32,pub b:i32}
impl Rect {
    pub fn center(self)->Result<Point>{
        if self.r<=self.l+3||self.b<=self.t+3{return Err("Missing UI target".into())}
        Ok(Point{x:self.l+(self.r-self.l)/2,y:self.t+(self.b-self.t)/2})
    }
}
#[repr(C)] #[derive(Default)]
struct Gui{size:u32,flags:u32,active:H,focus:H,capture:H,menu:H,moving:H,caret:H,cursor:Rect}
#[repr(C)]
struct LastInput{size:u32,ms:u32}
#[repr(C)] #[derive(Default,Copy,Clone)]
struct Mouse{x:i32,y:i32,data:u32,flags:u32,time:u32,tag:usize}
#[repr(C)] #[derive(Default,Copy,Clone)]
struct Key{vk:u16,scan:u16,flags:u32,time:u32,tag:usize}
#[repr(C)]
union Payload {mouse:Mouse,key:Key}
#[repr(C)]
pub struct Input{kind:u32,payload:Payload}
const _:()=assert!(size_of::<Input>()==40 && size_of::<Key>()==24 && size_of::<Gui>()==72);

#[link(name="user32")]
extern "system" {
    fn GetForegroundWindow()->H;
    fn GetGUIThreadInfo(t:u32,g:*mut Gui)->i32;
    fn GetWindowThreadProcessId(w:H,p:*mut u32)->u32;
    fn GetAncestor(w:H,k:u32)->H;
    fn GetWindow(w:H,k:u32)->H;
    fn GetDlgCtrlID(w:H)->i32;
    fn IsWindowVisible(w:H)->i32;
    fn IsWindowEnabled(w:H)->i32;
    fn IsIconic(w:H)->i32;
    fn GetClassNameW(w:H,s:*mut u16,n:i32)->i32;
    fn GetWindowTextW(w:H,s:*mut u16,n:i32)->i32;
    fn GetWindowRect(w:H,r:*mut Rect)->i32;
    fn GetLastInputInfo(info:*mut LastInput)->i32;
    fn GetAsyncKeyState(k:i32)->i16;
    fn GetCursorPos(p:*mut Point)->i32;
    fn WindowFromPoint(p:Point)->H;
    fn GetSystemMetrics(i:i32)->i32;
    fn SendInput(n:u32,data:*const Input,size:i32)->u32;
    fn SendMessageTimeoutW(w:H,m:u32,wp:usize,lp:isize,flags:u32,ms:u32,out:*mut usize)->isize;
    fn EnumWindows(cb:unsafe extern "system" fn(H,isize)->i32,param:isize)->i32;
    fn SetProcessDpiAwarenessContext(c:H)->i32;
    fn MessageBoxW(owner:H,message:*const u16,title:*const u16,kind:u32)->i32;
    fn RegisterHotKey(h:H,id:i32,modifiers:u32,vk:u32)->i32;
    fn UnregisterHotKey(h:H,id:i32)->i32;
    fn PeekMessageW(msg:*mut c_void,w:H,min:u32,max:u32,remove:u32)->i32;
}
#[link(name="kernel32")]
extern "system" {
    fn OpenProcess(access:u32,inherit:i32,id:u32)->H;
    fn CloseHandle(h:H)->i32;
    fn QueryFullProcessImageNameW(h:H,flags:u32,path:*mut u16,len:*mut u32)->i32;
    fn WaitForSingleObject(h:H,ms:u32)->u32;
    fn CreateMutexW(a:usize,owned:i32,name:*const u16)->H;
    fn GetLastError()->u32;
}
pub struct Handle(H);
impl Drop for Handle {fn drop(&mut self){unsafe{CloseHandle(self.0);}}}
fn wide(s:&str)->Vec<u16>{s.encode_utf16().chain([0]).collect()}
pub fn init()->Result<Handle>{
    unsafe {
        if SetProcessDpiAwarenessContext(-4)==0 {return Err("DPI setup failed".into())}
        let h=CreateMutexW(0,0,wide(r"Local\LocalPilot_Notepad_Phase1").as_ptr());
        if h==0{return Err("Cannot take run lock".into())}
        let m=Handle(h);
        if GetLastError()==183 {return Err("Another demo is active".into())}
        Ok(m)
    }
}
pub fn prompt(body:&str,style:u32)->i32 {
    unsafe{MessageBoxW(0,wide(body).as_ptr(),wide("LocalPilot  ·  Desktop").as_ptr(),style)}
}
// Register Esc only during the short input sequence. A queued press stays latched between actions.
pub struct Stop;
impl Stop {
    pub fn arm()->Result<Self>{
        if unsafe{RegisterHotKey(0,1792,0x4000,27)}==0{return Err("Esc is unavailable".into())}
        Ok(Stop)
    }
}
impl Drop for Stop{fn drop(&mut self){unsafe{UnregisterHotKey(0,1792);}}}
pub fn interrupted()->bool {
    let mut data=[0usize;10];
    unsafe { PeekMessageW(data.as_mut_ptr().cast(),-1,0x312,0x312,0)!=0 ||
        [1,2,4,5,6,16,17,18,27,91,92].into_iter().any(|k|GetAsyncKeyState(k)<0) }
}
pub fn last()->Result<u32>{
    let mut li=LastInput{size:8,ms:0};
    if unsafe{GetLastInputInfo(&mut li)}==0{return Err("Cannot verify input state".into())}
    Ok(li.ms)
}
pub fn foreground()->H{unsafe{GetForegroundWindow()}}
pub fn focus()->H{
    let mut g=Gui{size:size_of::<Gui>() as _,..Default::default()};
    if unsafe{GetGUIThreadInfo(0,&mut g)}==0||g.capture!=0||g.moving!=0{return 0}
    g.focus
}
pub fn pid(w:H)->u32{let mut p=0;unsafe{GetWindowThreadProcessId(w,&mut p);}p}
pub fn root(w:H)->H {unsafe{GetAncestor(w,2)}}
pub fn owner(w:H)->H {unsafe{GetWindow(w,4)}}
pub fn control_id(w:H)->i32{unsafe{GetDlgCtrlID(w)}}
pub fn live(w:H)->bool{unsafe{IsWindowVisible(w)!=0&&IsWindowEnabled(w)!=0&&IsIconic(w)==0}}
pub fn rect(w:H)->Result<Rect>{
    let mut r=Rect::default();
    if unsafe{GetWindowRect(w,&mut r)}==0{return Err("Window missing".into())}
    Ok(r)
}
pub fn class(w:H)->String{let mut b=[0u16;100];let n=unsafe{GetClassNameW(w,b.as_mut_ptr(),100)};String::from_utf16_lossy(&b[..n as usize])}
pub fn title(w:H)->String{let mut b=[0u16;256];let n=unsafe{GetWindowTextW(w,b.as_mut_ptr(),256)};String::from_utf16_lossy(&b[..n as usize])}
pub fn notepads()->Result<Vec<H>>{
    unsafe extern "system" fn collect(w:H,ptr:isize)->i32{
        if class(w)=="Notepad" {(*(ptr as *mut Vec<H>)).push(w)}
        1
    }
    let mut v=Vec::new();
    if unsafe{EnumWindows(collect,&mut v as *mut _ as isize)}==0{return Err("Window discovery failed".into())}
    Ok(v)
}
impl Handle{
    fn pin(id:u32)->Result<(Self,String)>{
        let hp=Self(unsafe{OpenProcess(0x101000,0,id)});
        let mut b=[0u16;1024];let mut n=1024;
        if hp.0==0||unsafe{QueryFullProcessImageNameW(hp.0,0,b.as_mut_ptr(),&mut n)}==0{return Err("No process identity".into())}
        let path=String::from_utf16_lossy(&b[..n as usize]).to_ascii_lowercase();
        Ok((hp,path))
    }
    pub fn pin_calculator(id:u32)->Result<Self>{
        let (hp,path)=Self::pin(id)?;
        if !path.starts_with(r"c:\program files\windowsapps\microsoft.windowscalculator_") ||
           !path.ends_with(r"__8wekyb3d8bbwe\calculatorapp.exe") { return Err("Unrecognized Calculator executable".into()) }
        Ok(hp)
    }
    pub fn pin_frame(id:u32)->Result<Self>{
        let (hp,path)=Self::pin(id)?;
        if path!=r"c:\windows\system32\applicationframehost.exe" {return Err("Unexpected Calculator host".into())}
        Ok(hp)
    }
    pub fn pin_notepad(id:u32)->Result<Self>{
        let (hp,path)=Self::pin(id)?;
        if !path.starts_with(r"c:\program files\windowsapps\microsoft.windowsnotepad_") ||
           !path.ends_with(r"__8wekyb3d8bbwe\notepad\notepad.exe"){return Err("Unrecognized Notepad executable".into())}
        Ok(hp)
    }
    pub fn running(&self)->bool {unsafe{WaitForSingleObject(self.0,0)==258}}
}
fn query(w:H,msg:u32,wp:usize,lp:isize)->Result<usize>{
    let mut n=0;
    if unsafe{SendMessageTimeoutW(w,msg,wp,lp,0x22,450,&mut n)}==0 {return Err("Control not responsive".into())}
    Ok(n)
}
pub fn edit_value(w:H)->Result<String>{
    let mut data=[0u16;260];
    let n=query(w,13,data.len(),data.as_mut_ptr() as isize)?;
    if n>=data.len()-1 {return Err("Unexpected control value".into())}
    String::from_utf16(&data[..n]).map_err(|_|"Invalid text".into())
}
pub fn selection(w:H)->Result<(usize,usize)>{
    let s=query(w,0xb0,0,0)?;
    Ok((s&65535,(s>>16)&65535))
}
pub fn cursor()->Result<Point>{let mut p=Point::default();if unsafe{GetCursorPos(&mut p)}==0{return Err("Cursor unavailable".into())}Ok(p)}
pub fn hit(p:Point)->H{unsafe{WindowFromPoint(p)}}
pub fn mouse_move(p:Point)->Result<Vec<Input>>{
    let (l,t,w,h)=unsafe{(GetSystemMetrics(76),GetSystemMetrics(77),GetSystemMetrics(78),GetSystemMetrics(79))};
    Ok(vec![mouse(normalize(p.x,l,w)?,normalize(p.y,t,h)?,0xc001)])
}
fn mouse(x:i32,y:i32,flags:u32)->Input{Input{kind:0,payload:Payload{mouse:Mouse{x,y,flags,..Default::default()}}}}
pub fn click()->Vec<Input>{vec![mouse(0,0,2),mouse(0,0,4)]}
fn key(vk:u16,scan:u16,flags:u32)->Input{Input{kind:1,payload:Payload{key:Key{vk,scan,flags,..Default::default()}}}}
pub fn text(s:&str)->Vec<Input>{
    s.encode_utf16().flat_map(|c|[key(0,c,4),key(0,c,6)]).collect()
}
pub fn chord(keys:&[u16])->Vec<Input>{
    keys.iter().map(|&k|key(k,0,0)).chain(keys.iter().rev().map(|&k|key(k,0,2))).collect()
}
pub fn dispatch(batch:Vec<Input>)->Result<u32>{
    let n=batch.len() as u32;
    if n==0||n>400 {return Err("Invalid batch size".into())}
    let mut token=Once::default(); token.begin()?;
    let sent=unsafe{SendInput(n,batch.as_ptr(),size_of::<Input>() as i32)};
    token.ack(n,sent)?;
    let stamp=last()?;
    sleep(Duration::from_millis(95));
    if interrupted() || stamp!=last()? {return Err("Activity detected during input".into())}
    Ok(stamp)
}
pub fn calculators()->Result<Vec<H>>{
    unsafe extern "system" fn collect(w:H,p:isize)->i32{
        if matches!(class(w).as_str(),"ApplicationFrameWindow"|"Windows.UI.Core.CoreWindow"|"WinUIDesktopWin32WindowClass") && title(w)=="Calculator" {
            (*(p as *mut Vec<H>)).push(w);
        }
        1
    }
    let mut windows=Vec::new();
    if unsafe{EnumWindows(collect,&mut windows as *mut _ as isize)}==0{return Err("Cannot enumerate Calculator windows".into())}
    Ok(windows)
}
