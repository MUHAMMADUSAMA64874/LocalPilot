pub type Result<T> = std::result::Result<T, String>;
pub struct Gate {
    pub expected: isize, pub foreground: isize, pub same_process: bool, pub same_editor: bool,
    pub exact_content: bool, pub approved: bool, pub previous_input: u32, pub last_input: u32,
    pub abort: bool, pub elapsed: u128,
}
#[derive(Default)]
pub struct Once(u8);
impl Gate {
    pub fn check(&self) -> Result<()> {
        if self.abort || !self.approved { return Err("Cancelled or a modifier is held".into()) }
        if self.elapsed >= 30000 {return Err("30 second action window expired".into())}
        if self.expected == 0 || self.foreground != self.expected {return Err("Foreground window changed".into())}
        if !self.same_process || !self.same_editor {return Err("Target identity changed".into())}
        if !self.exact_content {return Err("Unexpected document or selection".into())}
        if self.previous_input != self.last_input {return Err("Other input detected".into())}
        Ok(())
    }
}
pub fn normalize(p:i32, left:i32, width:i32)->Result<i32>{
    let offset = p as i64-left as i64;
    if !(1..=65536).contains(&width) || offset<0 || offset>=width as i64 {
        return Err("Point outside virtual desktop".into())
    }
    Ok(((offset*65536+32768)/width as i64) as i32)
}
#[cfg(test)]
fn saved(data:&[u8])->bool{ crate::intent::matches_note(data,"Usama",true) }
pub fn grew(a:f64,b:f64)->bool { a>0. && b.is_finite() && b>a }
impl Once {
    pub fn begin(&mut self)->Result<()> {
        if self.0!=0 {return Err("Duplicate dispatch".into())}
        self.0=1; Ok(())
    }
    pub fn ack(&mut self,count:u32,sent:u32)->Result<()> {
        if self.0!=1 {return Err("Dispatch not pending".into())}
        self.0=2;
        if sent==0 || sent!=count {return Err("Partial input batch. No retry".into())}
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample() -> Gate {
        Gate { expected: 52, foreground: 52, same_process: true, same_editor: true, exact_content: true,
            approved: true, previous_input: 100, last_input: 100, abort: false, elapsed: 1 }
    }
    #[test] fn verified_target_allows_one_step() { assert!(sample().check().is_ok()); }
    #[test] fn never_send_to_another_window() {
        assert!(Gate{foreground:17,..sample()}.check().is_err());
        assert!(Gate{foreground:0,expected:0,..sample()}.check().is_err());
    }
    #[test] fn reject_reused_handle_or_different_editor() {
        assert!(Gate{same_process:false,..sample()}.check().is_err());
        assert!(Gate{same_editor:false,..sample()}.check().is_err());
    }
    #[test] fn reject_unknown_text_or_missing_consent() {
        assert!(Gate{exact_content:false,..sample()}.check().is_err());
        assert!(Gate{approved:false,..sample()}.check().is_err());
    }
    #[test] fn operator_intervention_has_priority() {
        assert!(Gate{abort:true,..sample()}.check().is_err());
        assert!(Gate{last_input:101,..sample()}.check().is_err());
    }
    #[test] fn expiry_is_strict() { assert!(Gate{elapsed:30000,..sample()}.check().is_err()); }
    #[test] fn virtual_desktop_roundtrip_including_negative_monitors() {
        for (left,width) in [(-1920,3840),(0,1600),(0,2560),(-2560,6400)] {
            for x in [left,left+1,0,17,left+width/2,left+width-1] {
                let n = normalize(x,left,width).expect("on screen");
                assert_eq!(left+n*width/65536,x);
            }
        }
    }
    #[test] fn invalid_screen_never_clamps_to_edges() {
        for (p,x,w) in [(-1,0,800),(800,0,800),(0,0,0),(1,0,-1),(0,0,100000)] {
            assert!(normalize(p,x,w).is_err());
        }
    }
    #[test] fn only_verified_markdown_accepted() {
        assert!(saved(b"# Usama"));
        assert!(saved(b"\xef\xbb\xbf# Usama\r\n"));
        for invalid in ["Usama","## Usama","# Usama!","# Usama\nextra","# ","# Usama\n\n","# Usama\0"] {
            assert!(!saved(invalid.as_bytes()));
        }
    }
    #[test] fn notepad_windows_markdown_writer(){
        assert!(saved(b"# Usama\r\n\r\n"));
        assert!(!saved(b"# Usama\r\n\r\nx"));
        assert!(!saved(b"# Usama\r\n\r\n\r\n"));
    }
    #[test] fn font_change_requires_genuine_growth() {
        assert!(grew(11.,22.));
        assert!(!grew(11.,11.));
        assert!(!grew(0.,18.));
        assert!(!grew(11.,f64::NAN));
    }
    #[test] fn interrupted_batch_is_never_replayed(){
        let mut a=Once::default();
        assert!(a.begin().is_ok());
        assert!(a.begin().is_err());
        assert!(a.ack(2,1).is_err());
        assert!(a.begin().is_err());
    }
    #[test] fn matching_count_once_only() {
        let mut a=Once::default();
        assert!(a.ack(2,2).is_err());
        assert!(a.begin().is_ok()); assert!(a.ack(2,2).is_ok());
        assert!(a.begin().is_err());assert!(a.ack(2,2).is_err());
    }
}
