//! Read only the newly launched Standard Calculator. UIA locates controls;
//! SendInput supplies the actual digits and mouse clicks. No Invoke or clipboard.
use crate::{desktop,guard::{Gate,Result},notepad::Run,screen,uia::{Element,Ui},win::*};
use std::{process::Command,thread::sleep,time::{Instant,Duration}};

fn need(ok:bool,error:&str)->Result<()> {if ok {Ok(())}else{Err(error.into())}}
fn delay(ms:u64){sleep(Duration::from_millis(ms))}
struct Surface{
    display:Element,formula:Element,operator:Element,equals:Element,
}
impl Surface{
    fn read(ui:&Ui,w:H,op:&str)->Result<Self>{
        let mut list=Vec::new();
        for e in ui.elements(w)? {
            let id=e.automation_id()?;
            if id==op || matches!(id.as_str(),"CalculatorResults"|"CalculatorExpression"|"equalButton"|"Header"){
                list.push((id,e))
            }
        }
        let mut take=|id:&str|->Result<Element>{
            let mut matches=list.iter().enumerate().filter(|(_,e)|e.0==id);
            let i=matches.next().ok_or_else(||format!("Calculator missing {id}. Use English Standard mode."))?.0;
            need(matches.next().is_none(),"Ambiguous Calculator control")?;
            Ok(list.swap_remove(i).1)
        };
        let display=take("CalculatorResults")?;
        let formula=take("CalculatorExpression")?;
        let operator=take(op)?;
        let equals=take("equalButton")?;
        let mode=take("Header")?;
        let name=mode.name()?;
        if !matches!(name.trim(),"Standard"|"Standard Calculator mode"|"Standard Calculator"|"Standard mode") {return Err("Choose Standard mode in English Calculator".into())}
        need(display.visible()?&&operator.visible()?&&equals.visible()?,"Calculator controls unavailable")?;
        need(operator.kind()?==50000&&equals.kind()?==50000,"Unknown Calculator buttons")?;
        let id=display.process()?;
        need(id!=0&&[&formula,&operator,&equals,&mode].into_iter().all(|e|e.process()==Ok(id)),"Mixed Calculator processes")?;
        Ok(Self{display,formula,operator,equals})
    }
    fn number(&self)->Result<i64>{
        need(self.display.visible()?,"Display is not available")?;
        let label=self.display.name()?;
        screen::display(&label)
    }
}
struct Driver<'a>{
    s:Surface,w:H,id:u32,host:u32,frame:Option<Handle>,app:Handle,
    initial:Rect,stamp:u32,run:&'a mut Run,
}
impl Driver<'_>{
    fn guard(&self)->Result<()>{
        let focus=focus();
        let identity=self.app.running()&&self.frame.as_ref().is_none_or(|p|p.running())
            &&pid(self.w)==self.host&&live(self.w)&&title(self.w)=="Calculator"&&rect(self.w)?==self.initial;
        Gate{expected:self.w,foreground:foreground(),same_process:identity,
             same_editor:focus!=0&&root(focus)==self.w&&pid(focus)==self.id,
             approved:true,exact_content:true,previous_input:self.stamp,last_input:last()?,
             abort:interrupted(),elapsed:self.run.start.elapsed().as_millis()}.check()
    }
    fn send(&mut self,label:&str,batch:Vec<Input>)->Result<()>{
        self.run.record(&format!("PENDING {label} events={}",batch.len()))?;
        self.guard()?;
        self.stamp=dispatch(batch)?;
        self.run.record(&format!("SENT {label}"))?;
        self.guard()
    }
    fn digits(&mut self,digits:&str)->Result<()>{
        let mut expected=0;
        for c in digits.bytes(){
            need(c.is_ascii_digit(),"Invalid digit")?;
            self.send("Calculator digit",chord(&[c as u16]))?;
            expected=expected*10+i64::from(c-b'0');
            self.wait_value(expected)?;
        }
        self.run.record("VERIFIED Calculator operand on screen")
    }
    fn wait_value(&self,n:i64)->Result<()>{
        let start=Instant::now();
        loop{
            self.guard()?;
            if self.s.number()?==n {return Ok(())}
            need(start.elapsed().as_millis()<950,"Unexpected Calculator display")?;
            delay(40)
        }
    }
    fn button_point(&self,eq:bool)->Result<Point>{
        let button=if eq{&self.s.equals}else{&self.s.operator};
        need(button.visible()?&&button.process()?==self.id,"Calculator button unavailable")?;
        let p=button.rect()?.center()?;
        let target=hit(p);
        need(root(target)==self.w&&pid(target)==self.id,"Calculator button covered")?;
        Ok(p)
    }
    fn mouse(&mut self,eq:bool,expected:i64)->Result<()>{
        self.guard()?;
        let p=self.button_point(eq)?;
        let name=if eq{"equals"}else{"operator"};
        self.send(&format!("move to Calculator {name}"),mouse_move(p)?)?;
        need(cursor()?==p&&self.button_point(eq)?==p,"Calculator button moved")?;
        need(self.s.number()?==expected,"Calculator display changed before click")?;
        self.send(&format!("click Calculator {name}"),click())
    }
    fn final_value(&self,expression:&str)->Result<i64>{
        self.guard()?;
        let raw=self.s.formula.name()?;
        need(screen::matches_formula(&raw,expression),"Calculator expression differs from preview")?;
        self.s.number()
    }
}
fn lookup(ui:&Ui,old:&[H],op:&str,stamp:u32)->Result<(H,Surface)>{
    let start=Instant::now();
    let mut why="Expected a new foreground Calculator window".to_string();
    while start.elapsed()<Duration::from_secs(9){
        need(!interrupted()&&last()?==stamp,"Input changed while starting Calculator")?;
        let live=calculators()?.into_iter().filter(|w|live(*w)).collect::<Vec<_>>();
        if let Some(w)=screen::fresh(old,&live){
            if foreground()==w {
                match Surface::read(ui,w,op){
                    Ok(s)=>return Ok((w,s)),
                    Err(e)=>why=e,
                }
            }
        }
        delay(140)
    }
    Err(why)
}

pub fn execute(run:&mut Run,expression:&str,result:i64,stamp:u32)->Result<(String,u32)>{
    let pieces:Vec<_>=expression.split(' ').collect();
    let [a,op,b]=pieces[..] else{return Err("Invalid equation".into())};
    let button=match op{"+"=>"plusButton","-"=>"minusButton","*"=>"multiplyButton","/"=>"divideButton",_=>return Err("Unsupported operator".into())};
    let ui=Ui::new()?;
    let old=calculators()?;
    need(!interrupted()&&last()?==stamp,"Input changed before Calculator")?;
    let _child=Command::new(r"C:\Windows\System32\calc.exe").current_dir(&run.folder).spawn().map_err(|e|e.to_string())?;
    run.record(&format!("LAUNCH Calculator existing_windows={}",old.len()))?;
    let (w,s)=lookup(&ui,&old,button,stamp)?;
    let id=s.display.process()?;
    let host=pid(w);
    let app=Handle::pin_calculator(id)?;
    let frame=if id==host{None}else{Some(Handle::pin_frame(host)?)};
    delay(220);
    let mut d=Driver{s,w,id,host,frame,app,initial:rect(w)?,stamp,run};
    d.run.record(&format!("BOUND Calculator new_hwnd={w} pid={id} frame_pid={host} focus_pid={} standard=true",pid(focus())))?;
    d.run.record(&format!("Initial mode check foreground={} root={} visible={} numeric={} focus={}",foreground()==w,root(focus())==w,d.s.display.visible()?,d.s.number().is_ok(),class(focus())))?;
    d.guard()?;
    need(d.s.number()?==0,"New Calculator must start at zero")?;
    d.digits(a)?;
    d.mouse(false,a.parse().map_err(|_|"Bad operand")?)?;
    d.digits(b)?;
    d.mouse(true,b.parse().map_err(|_|"Bad operand")?)?;
    d.wait_value(result)?;
    let before=d.final_value(expression)?;
    d.run.record("VERIFIED Calculator expression and display via UI Automation")?;
    let start=Instant::now();
    let answer=desktop::read_screen(before,||d.guard().is_err())?;
    let after=d.final_value(expression)?;
    let value=screen::confirm(before,&answer,after,result)?;
    d.run.record(&format!("VERIFIED Qwen readback and Rust result agree screen_ms={}",start.elapsed().as_millis()))?;
    d.guard()?;
    Ok((format!("{expression} = {value}"),d.stamp))
}
