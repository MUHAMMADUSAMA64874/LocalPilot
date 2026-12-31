//! Minimal UI Automation client, Windows SDK UIAutomationClient.h.
//! COM indices include the three IUnknown methods. No default action is invoked here.
use crate::{guard::Result,win::{H,Rect}};
use std::{ffi::c_void,ptr::null_mut};

type P=*mut c_void;
type Bstr=*mut u16;
#[repr(C)]
struct Guid(u32,u16,u16,[u8;8]);
const AUTOMATION:Guid=Guid(0xff48dba4,0x60ef,0x4201,[0xaa,0x87,0x54,0x10,0x3e,0xef,0x59,0x4e]);
const CLIENT:Guid=Guid(0x30cbe57d,0xd9d0,0x452a,[0xab,0x13,0x7a,0xc5,0xac,0x48,0x25,0xee]);
const TEXT:Guid=Guid(0x32eba289,0x3583,0x42c9,[0x9c,0x59,0x3b,0x6d,0x9a,0x1e,0x9b,0x6a]);
#[repr(C)]
#[derive(Default)]
struct Variant {kind:u16,pad:[u16;3],number:f64,rest:u64}
#[link(name="ole32")]
extern "system"{
    fn CoInitializeEx(reserved:usize,model:u32)->i32;
    fn CoUninitialize();
    fn CoCreateInstance(cls:&Guid,outer:usize,ctx:u32,iid:&Guid,out:*mut P)->i32;
}
#[link(name="oleaut32")]
extern "system"{
    fn SysFreeString(b:Bstr);
    fn SysStringLen(b:Bstr)->u32;
    fn VariantClear(v:*mut Variant)->i32;
}
struct Com(P);
impl Com {
    fn from(p:P)->Result<Self>{if p.is_null(){Err("UI Automation object missing".into())}else{Ok(Self(p))}}
    unsafe fn method(&self,index:usize)->P{*(*(self.0 as *const *const P)).add(index)}
}
impl Drop for Com{fn drop(&mut self){unsafe{
    let release:unsafe extern "system" fn(P)->u32=std::mem::transmute(self.method(2));
    release(self.0);
}}}
fn ok(hr:i32)->Result<()>{
    if hr<0 {Err(format!("UI Automation error 0x{:08x}",hr as u32))}else{Ok(())}
}
macro_rules! call {
    ($obj:expr, $slot:expr $(, $ty:ty => $value:expr)* ) => {{
        let o=&$obj;
        unsafe {
            let f:unsafe extern "system" fn(P $(,$ty)* )->i32=std::mem::transmute(o.method($slot));
            ok(f(o.0 $(,$value)* ))
        }
    }}
}
fn string(b:Bstr)->Result<String>{
    if b.is_null(){return Ok(String::new())}
    unsafe{
        let text=String::from_utf16(std::slice::from_raw_parts(b,SysStringLen(b) as usize));
        SysFreeString(b);text.map_err(|_|"Invalid UI string".into())
    }
}
struct Apt;
impl Drop for Apt{fn drop(&mut self){unsafe{CoUninitialize()}}}
pub struct Ui {client:Com,all:Com,_apt:Apt}
pub struct Element(Com);
impl Ui{
    pub fn new()->Result<Self>{
        unsafe{ok(CoInitializeEx(0,0))?}
        let apt=Apt;
        let mut c=null_mut();
        unsafe{ok(CoCreateInstance(&AUTOMATION,0,1,&CLIENT,&mut c))?}
        let client=Com::from(c)?;
        let mut cond=null_mut();
        call!(client,21,*mut P=>&mut cond)?;
        Ok(Self{client,all:Com::from(cond)?,_apt:apt})
    }
    pub fn at(&self,w:H)->Result<Element>{
        let mut p=null_mut();call!(self.client,6,H=>w,*mut P=>&mut p)?;
        Ok(Element(Com::from(p)?))
    }
    pub fn elements(&self,w:H)->Result<Vec<Element>>{
        let el=self.at(w)?;
        let mut p=null_mut();
        call!(el.0,6,i32=>4,P=>self.all.0,*mut P=>&mut p)?;
        let list=Com::from(p)?;
        let mut n=0;
        call!(list,3,*mut i32=>&mut n)?;
        if !(1..=512).contains(&n){return Err("Unexpected accessibility tree".into())}
        let mut v=Vec::new();
        for i in 0..n{
            let mut item=null_mut();
            call!(list,4,i32=>i,*mut P=>&mut item)?;
            v.push(Element(Com::from(item)?));
        }
        Ok(v)
    }
    pub fn editor(&self,w:H)->Result<H>{
        let mut tabs=0;let mut docs=Vec::new();
        for el in self.elements(w)?{
            match el.kind()?{
                50019=>tabs+=1,
                50030=>docs.push(el.handle()?),
                _=>{}
            }
        }
        if tabs!=1 || docs.len()!=1 || docs[0]==0 {return Err(format!("Need one tab and editor (tabs={tabs}, editors={})",docs.len()))}
        Ok(docs[0])
    }
    // Notepad's save-format chooser is an in-window XAML prompt.
    pub fn markdown(&self,w:H)->Result<Rect>{
        let mut matches=Vec::new();
        let mut options=Vec::new();
        for el in self.elements(w)? {
            if el.kind()?!=50000 {continue}
            let label=el.name()?;
            let s=label.trim_end_matches(['.','…',' ']).to_lowercase();
            if s.contains("save") || s.contains("markdown") {options.push(s.clone())}
            if matches!(s.as_str(),"save as markdown file"|"save as markdown"|"save as markdown (.md)"|"save as markdown file (.md)"){matches.push(el.rect()?)}
        }
        if matches.len()!=1{return Err(format!("No unique save-format button. Options: {options:?}"))}
        Ok(matches[0])
    }
    pub fn target(&self,w:H,kind:i32,name:&str)->Result<Rect>{
        let mut matches=Vec::new();
        for el in self.elements(w)?{
            if el.kind()?==kind && el.name()?==name { matches.push(el.rect()?); }
        }
        if matches.len()!=1{return Err(format!("Missing or ambiguous {name} control"))}
        Ok(matches[0])
    }
}
impl Element{
    pub fn activate(&self)->Result<()>{call!(self.0,3)}
    pub fn kind(&self)->Result<i32>{let mut n=0;call!(self.0,21,*mut i32=>&mut n)?;Ok(n)}
    pub fn name(&self)->Result<String>{let mut b=null_mut();call!(self.0,23,*mut Bstr=>&mut b)?;string(b)}
    fn handle(&self)->Result<H>{let mut h=0;call!(self.0,36,*mut H=>&mut h)?;Ok(h)}
    pub fn rect(&self)->Result<Rect>{let mut r=Rect::default();call!(self.0,43,*mut Rect=>&mut r)?;Ok(r)}
    pub fn text_and_font(&self)->Result<(String,f64)>{
        let mut p=null_mut();
        call!(self.0,14,i32=>10014,&Guid=>&TEXT,*mut P=>&mut p)?;
        let pat=Com::from(p)?;
        let mut range=null_mut();
        call!(pat,7,*mut P=>&mut range)?;
        let range=Com::from(range)?;
        let mut b=null_mut();
        call!(range,12,i32=>128,*mut Bstr=>&mut b)?;
        let content=string(b)?;
        let mut v=Variant::default();
        call!(range,9,i32=>40006,*mut Variant=>&mut v)?;
        let size=if v.kind==5 {v.number}else{0.0};
        unsafe{VariantClear(&mut v);}
        Ok((content.trim_end_matches(['\r','\n']).to_string(),size))
    }
}
// Slots verified against UIAutomationClient.h in the local Windows SDK.
impl Element {
    pub fn automation_id(&self)->Result<String>{
        let mut b=null_mut();call!(self.0,29,*mut Bstr=>&mut b)?;string(b)
    }
    pub fn process(&self)->Result<u32>{
        let mut n=0;call!(self.0,20,*mut u32=>&mut n)?;Ok(n)
    }
    pub fn visible(&self)->Result<bool>{
        let mut off=1;let mut enabled=0;let mut private=1;
        call!(self.0,38,*mut i32=>&mut off)?;
        call!(self.0,28,*mut i32=>&mut enabled)?;
        call!(self.0,35,*mut i32=>&mut private)?;
        Ok(off==0&&enabled!=0&&private==0)
    }
}
