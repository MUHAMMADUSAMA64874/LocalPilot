use crate::{intent::{Plan,matches_note},guard::{Gate,Result,grew},win::*,uia::Ui};
use std::{fs::{self,File,OpenOptions},io::Write,path::{PathBuf},process::Command,thread::sleep,time::{Duration,Instant,SystemTime,UNIX_EPOCH}};

const EDIT:&str="RichEditD2DPT";

fn delay(ms:u64){sleep(Duration::from_millis(ms))}
fn need(ok:bool,msg:&str)->Result<()> { if ok {Ok(())}else{Err(msg.into())} }
fn io<T>(o:std::io::Result<T>)->Result<T>{o.map_err(|e|e.to_string())}
fn wait_for<T>(ms:u64,mut condition:impl FnMut()->Result<T>)->Result<T>{
    let until=Instant::now()+Duration::from_millis(ms);
    loop {
        need(!interrupted(),"Cancelled")?;
        match condition(){
            Ok(v)=>return Ok(v),
            Err(e) if Instant::now()>=until=>return Err(e),
            Err(_)=>delay(65)
        }
    }
}

pub struct Run {pub folder:PathBuf, file:PathBuf, log:File, pub start:Instant, n:usize}
impl Run {
    pub fn new(heading:bool)->Result<Self>{
        let anchor=crate::brain::project()?.join(r"desktop\runs");
        io(fs::create_dir_all(&anchor))?;
        let expected=format!(r"\\?\{}",anchor.display());
        need(io(anchor.canonicalize())?.to_string_lossy().eq_ignore_ascii_case(&expected),"Unexpected output directory")?;
        let id=SystemTime::now().duration_since(UNIX_EPOCH).map_err(|_|"Clock error")?.as_millis();
        let dir=anchor.join(format!("run-{id}-{}",std::process::id()));
        io(fs::create_dir(&dir))?;
        let out=dir.join(if heading {"Note.md"} else {"Note.txt"});
        let log=io(OpenOptions::new().create_new(true).write(true).open(dir.join("steps.log")))?;
        Ok(Self{folder:dir,file:out,log,start:Instant::now(),n:0})
    }
    pub fn record(&mut self,event:&str)->Result<()>{
        self.n+=1;
        let line=format!("{:02} {:>6} ms  {}",self.n,self.start.elapsed().as_millis(),event);
        println!("{line}");
        io(writeln!(self.log,"{line}"))?;io(self.log.sync_data())
    }
    fn absent(&self)->Result<()>{
        let target=io(self.folder.canonicalize())?;
        need(target.to_string_lossy().eq_ignore_ascii_case(&format!(r"\\?\{}",self.folder.display())),"Output directory changed")?;
        for e in io(fs::read_dir(&self.folder))? {
            need(io(e)?.file_name()=="steps.log","Destination changed. No overwrite allowed")?;
        }
        need(!io(self.file.try_exists())?,"Output already exists")
    }
    fn verify(&self,plan:&Plan)->Result<()>{
        let meta=io(fs::symlink_metadata(&self.file))?;
        need(meta.is_file() && !meta.is_symlink() && meta.len()<=400,"Unexpected output file")?;
        need(matches_note(&io(fs::read(&self.file))?,&plan.text,plan.heading),"The saved file did not match the approved note")
    }
}

struct Driver<'a>{
    ui:Ui, w:H, ed:H, process:Handle, id:u32, initial:Rect, stamp:u32,
    run:&'a mut Run, plan:&'a Plan,
}
impl<'a> Driver<'a>{
    fn start(run:&'a mut Run,plan:&'a Plan,stamp:u32)->Result<Self>{
        let ui=Ui::new()?;
        let old=notepads()?;
        need(!interrupted(),"Release mouse and modifier keys first")?;
        run.absent()?;
        
        need(!interrupted()&&last()?==stamp,"Input changed before Notepad")?;
        let child=io(Command::new(r"C:\Windows\System32\notepad.exe").current_dir(&run.folder).spawn())?;
        run.record(&format!("LAUNCH Notepad pid={} existing_windows={}",child.id(),old.len()))?;
        let w=wait_for(8000,||{
            let fresh=notepads()?.into_iter().filter(|h|!old.contains(h)&&live(*h)).collect::<Vec<_>>();
            need(fresh.len()==1,"One new Notepad window required")?;
            Ok(fresh[0])
        })?;
        let id=pid(w);
        let process=Handle::pin_notepad(id)?;
        run.record(&format!("WINDOW new_hwnd={w} pid={id}"))?;
        let ed=wait_for(3000,||{
            need(title(w).starts_with("Untitled"),"Expected an untitled document")?;
            let e=ui.editor(w)?;
            need(pid(e)==id&&class(e)==EDIT&&root(e)==w,"No unique RichEdit control")?;
            need(ui.at(e)?.text_and_font()?.0.is_empty()&&edit_value(e)?.is_empty(),"Document is not blank")?;
            Ok(e)
        })?;
        if foreground()!=w && last()?==stamp && !interrupted() {
            let activated=ui.at(ed)?.activate().is_ok();
            run.record(&format!("Initial UI Automation focus request accepted={activated}"))?;
        }
        wait_for(2200,||need(foreground()==w && focus()==ed,"Focus not granted by Windows"))?;
        delay(290);
        let initial=rect(w)?;
        run.record(&format!("BOUND new_hwnd={w} notepad_pid={id} editor={ed} tabs=1 blank=true"))?;
        let driver=Self{ui,w,ed,process,id,initial,stamp,run,plan};
        driver.check(w,focus()==ed,true)?;
        Ok(driver)
    }
    fn check(&self,target:H,editor_ok:bool,content_ok:bool)->Result<()>{
        let identity=self.process.running()&&pid(self.w)==self.id&&pid(target)==self.id&&
            root(self.ed)==self.w&&pid(self.ed)==self.id&&class(self.ed)==EDIT&&
            class(self.w)=="Notepad"&&rect(self.w)?==self.initial&&live(target);
        Gate{expected:target,foreground:foreground(),same_process:identity,same_editor:editor_ok,
            exact_content:content_ok,approved:true,previous_input:self.stamp,last_input:last()?,
            abort:interrupted(),elapsed:self.run.start.elapsed().as_millis()}.check()
    }
    fn content(&self,want:&str)->Result<f64>{
        need(self.ui.editor(self.w)?==self.ed,"Unexpected tab or editor")?;
        let (s,size)=self.ui.at(self.ed)?.text_and_font()?;
        need(s==want,"Document differs from expected demo text")?;
        Ok(size)
    }
    fn send(&mut self,label:&str,inputs:Vec<Input>,target:H,verify:impl Fn(&Self)->Result<()>)->Result<()>{
        self.run.record(&format!("PENDING {label} events={}",inputs.len()))?;
        verify(self)?;
        self.check(target,true,true)?;
        self.stamp=dispatch(inputs)?;
        self.run.record(&format!("SENT {label}"))?;
        if label.starts_with("move to") && foreground()==self.w {
            let pt=cursor()?;
            self.run.record(&format!("Observed cursor ({},{}) after move",pt.x,pt.y))?;
        }
        Ok(())
    }
    fn type_in_editor(&mut self,label:&str,inputs:Vec<Input>,want:&str)->Result<()>{
        self.send(label,inputs,self.w,|d|{
            d.content(want)?;
            d.check(d.w,focus()==d.ed,true)
        })
    }
    fn point(&self,kind:i32,label:&str)->Result<Point>{
        if kind==0 {return self.ui.markdown(self.w)?.center()}
        if kind==50030 {
            let r=rect(self.ed)?;
            return Ok(Point{x:r.l+(r.r-r.l)/2,y:r.t+25})
        }
        self.ui.target(self.w,kind,label)?.center()
    }
    fn mouse(&mut self,kind:i32,label:&str,want:&str)->Result<()>{
        // Wait out WinUI flyout animation. Never chase a target once a move has started.
        let mut previous=None;
        let mut matches=0;
        let p=wait_for(1900,||{
            let next=self.point(kind,label)?;
            if previous==Some(next){matches+=1}else{previous=Some(next);matches=0}
            need(matches>=2,"Control did not settle")?;
            Ok(next)
        })?;
        let over=|d:&Self|->Result<()>{
            if kind==0 {
                need(d.ui.at(d.ed)?.text_and_font()?.0==want,"Changed text under Save prompt")?;
            } else {d.content(want)?;}
            let now=d.point(kind,label)?;
            if now!=p{return Err(format!("Mouse target moved to {},{}",now.x,now.y))}
            let under=hit(p);let top=root(under);
            need(pid(under)==d.id && (top==d.w||owner(top)==d.w) &&
                (kind!=50030||under==d.ed),"Mouse target covered or outside Notepad")
        };
        self.send(&format!("move to {label} ({},{})",p.x,p.y),mouse_move(p)?,self.w,over)?;
        self.send(&format!("click {label}"),click(),self.w,|d|{
            over(d)?;
            let actual=cursor()?;
            if actual!=p {return Err(format!("Expected point {},{} but observed {},{} before click",p.x,p.y,actual.x,actual.y))}
            Ok(())
        })
    }
    fn dialog(&self,dlg:H,edit:H)->Result<()>{
        need(owner(dlg)==self.w&&class(dlg)=="#32770"&&title(dlg).eq_ignore_ascii_case("Save As"),"Unexpected dialog")?;
        need(root(edit)==dlg&&pid(edit)==self.id&&class(edit)=="Edit"&&
            control_id(edit)==1001&&live(edit)&&focus()==edit,"Save filename field not focused")?;
        self.check(dlg,true,true)
    }
    // Notepad can replace the plain-text editor with its formatted editor.
    // A handle change is allowed only for this exact post-click transition.
    fn verify_title(&mut self,before:f64)->Result<f64>{
        let old=self.ed;
        let (new,size)=wait_for(1950,||{
            need(self.process.running() && pid(self.w)==self.id && live(self.w) && foreground()==self.w,"Title window lost focus")?;
            let e=self.ui.editor(self.w)?;
            need(root(e)==self.w && pid(e)==self.id && live(e),"Heading control not visible")?;
            let (s,n)=self.ui.at(e)?.text_and_font()?;
            if class(e)!=EDIT || s!=self.plan.text || !grew(before,n) || focus()!=e || (old!=e&&live(old)){
                return Err(format!("Title verification hwnd={e} class={} focus={} original_live={} exact={} pts={n}",class(e),focus()==e,live(old),s==self.plan.text))
            }
            Ok((e,n))
        })?;
        self.ed=new;
        self.check(self.w,focus()==new,true)?;
        self.run.record(&format!("Title editor hwnd={new} previous={old}"))?;
        Ok(size)
    }
    fn save(&mut self)->Result<()>{
        self.run.absent()?;
        let note=self.plan.text.as_str();
        self.type_in_editor("Ctrl+S",chord(&[17,83]),note)?;
        let needs_choice=wait_for(2300,||{
            let top=foreground();
            if owner(top)==self.w && class(top)=="#32770" {return Ok(false)}
            need(top==self.w,"Save dialog not in the expected window")?;
            self.ui.markdown(self.w)?;
            Ok(true)
        })?;
        if needs_choice{
            need(self.plan.heading,"Unexpected format chooser for plain text")?;
            self.run.record("VERIFIED Markdown format chooser")?;
            self.mouse(0,"Save as Markdown",note)?;
        }
        let (dlg,edit)=wait_for(4500,||{
            let target=foreground(); let e=focus();
            if let Err(err)=self.dialog(target,e){
                if pid(target)==self.id && pid(e)==self.id {return Err(format!("{err} (class={} parent={} field={} id={})",class(target),owner(target)==self.w,class(e),control_id(e)))}
                return Err(err)
            }
            Ok((target,e))
        })?;
        self.run.record("VERIFIED owned Save As dialog and filename control")?;
        let path=self.run.file.to_str().ok_or("Bad path")?.to_owned();
        let mut events=chord(&[17,65]);events.extend(text(&path));
        self.send("enter unique D-drive filename",events,dlg,|d|d.dialog(dlg,edit))?;
        wait_for(1500,||need(edit_value(edit)?==path,"Filename verification failed"))?;
        self.send("confirm Save As",chord(&[13]),dlg,|d|{
            d.run.absent()?;d.dialog(dlg,edit)?;
            need(edit_value(edit)?==path,"Filename changed")
        })?;
        wait_for(4200,||self.run.verify(self.plan))?;
        self.run.record("VERIFIED approved bytes on disk")?;
        wait_for(2200,||{
            self.check(self.w,focus()==self.ed,true)?;
            need(title(self.w).starts_with("Note")&&!title(self.w).contains('*'),"Unexpected saved title")
        })?;
        self.content(note)?;
        delay(200);
        self.run.verify(self.plan)
    }
}

// The UI releases just one checked plan. A model never supplies a control,
// virtual key, process, filename, executable, or coordinate.
pub fn execute(run:&mut Run,plan:&Plan,stamp:u32)->Result<()> {
    let n=plan.text.encode_utf16().count();
    need(n>0 && n<=96 && !plan.text.chars().any(char::is_control),"Invalid text length or control character")?;
    run.record(&format!("APPROVED qwen35-4b cpu plan_ms={} heading={} save={} units={n}",plan.ms,plan.heading,plan.save))?;
    let mut d=Driver::start(run,plan,stamp)?;
    let note=plan.text.as_str();
    d.mouse(50030,"editor","")?;
    // Some WinUI editors repeat the final VK_PACKET in a burst. Dispatch
    // one scalar at a time and wait for the exact prefix. Never resend input.
    for (i,(prefix,ch,expected)) in typing_steps(note).into_iter().enumerate(){
        d.send(&format!("type character {}",i+1),text(ch),d.w,|d|{
            let obtained=d.ui.at(d.ed)?.text_and_font()?.0;
            d.check(d.w,focus()==d.ed,obtained==prefix)
        })?;
        let deadline=Instant::now()+Duration::from_millis(480);
        loop {
            d.check(d.w,focus()==d.ed,true)?;
            let obtained=d.ui.at(d.ed)?.text_and_font()?.0;
            if obtained==expected {break}
            if obtained!=prefix || Instant::now()>=deadline {
                return Err(format!("Could not verify character {}. Save blocked.",i+1))
            }
            delay(30);
        }
    }
    let before=wait_for(1800,||d.content(note))?;
    d.run.record(&format!("VERIFIED exact approved text font_before={before}pt"))?;
    if plan.heading {
        need(before>0.,"Cannot measure initial font size")?;
        // Put the caret in this paragraph by a real click. For bidirectional
        // runs its logical offset can differ from the visual end of the line.
        d.type_in_editor("Home",chord(&[36]),note)?;
        let position=selection(d.ed)?;
        d.mouse(50030,"editor",note)?;
        let next=selection(d.ed)?;
        need(next.0==next.1 && next.1<=n,"Invalid caret after mouse click")?;
        if note.is_ascii() && n<=20 {
            need(position==(0,0)&&next==(n,n),"Click did not reach the end of the line")?;
        }
        d.run.record(&format!("VERIFIED editor click caret_before={} caret_after={}",position.0,next.0))?;
        d.mouse(50000,"Headings",note)?;
        wait_for(1600,||d.point(50007,"Title"))?;
        d.run.record("VERIFIED heading menu opened")?;
        d.mouse(50007,"Title",note)?;
        let after=d.verify_title(before)?;
        d.run.record(&format!("VERIFIED font_after={after}pt via document Title"))?;
    }
    if plan.save {
        d.save()?;
        d.run.record(&format!("PASS {}",d.run.file.display()))
    } else {
        d.content(note)?;
        d.check(d.w,focus()==d.ed,true)?;
        d.run.absent()?;
        d.run.record("PASS Notepad draft. No save issued.")
    }
}

fn typing_steps(note:&str)->Vec<(&str,&str,&str)>{
    note.char_indices().map(|(i,c)|{
        let end=i+c.len_utf8();
        (&note[..i],&note[i..end],&note[..end])
    }).collect()
}

#[cfg(test)]
mod typing_tests {
    use super::*;
    #[test] fn never_queue_a_whole_urdu_word_as_one_keypress(){
        let chunks=typing_steps("سلام دنیا");
        assert_eq!(chunks.len(),9);
        assert_eq!(chunks[5],("سلام ","د","سلام د"));
        assert_eq!(chunks.last().unwrap().2,"سلام دنیا");
    }
    #[test] fn each_scalar_is_one_checked_step_and_surrogates_stay_together(){
        let chunks=typing_steps("A🙂ب");
        assert_eq!(chunks,vec![("","A","A"),("A","🙂","A🙂"),("A🙂","ب","A🙂ب")]);
        assert_eq!(chunks[1].1.encode_utf16().count(),2);
    }
    #[test] fn preserve_combining_marks_and_repeated_letters(){
        let chunks=typing_steps("اَباا");
        assert_eq!(chunks.len(),5);
        assert_eq!(chunks.last().unwrap().2,"اَباا");
    }
}
