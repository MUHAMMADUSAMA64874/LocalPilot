//! Trust boundary between the local language model and desktop operations.
//! Never accept keys, coordinates, file names or executable commands from the model.
#[derive(Debug, PartialEq, Eq)]
pub struct Plan {
    pub text: String,
    pub heading: bool,
    pub save: bool,
    pub ms: u64,
}
#[derive(Debug)]
pub struct Request {
    pub instructions: String,
    text: String,
}
type Result<T> = std::result::Result<T, String>;

const HINT: &str = "Write one short line in quotes, for example: Notepad mein \"Ali\" likho aur save karo.";
const LIMIT: usize = 96;

fn unsafe_char(c:char)->bool{
    c.is_control() || matches!(c, '\u{061c}' | '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' |
        '\u{2060}'..='\u{206f}' | '\u{feff}' | '\u{fffd}')
}
fn words(s:&str)->Vec<&str>{
    s.split(|c:char|c.is_whitespace()||",.?!;:،۔؟।".contains(c)).filter(|x|!x.is_empty()).collect()
}
fn any(ws:&[&str],options:&[&str])->bool{ws.iter().any(|w|options.contains(w))}

// Quoted content is opaque to the model. Without quotes accept only an unambiguous
// literal immediately before the Urdu/Hindi verb, or following type/write.
fn span(raw:&str)->Result<(usize,usize,usize,usize)>{
    let markers:Vec<_>=raw.char_indices().filter(|(_,c)|matches!(c,'"'|'“'|'”'|'‘'|'’'|'\'')).collect();
    if !markers.is_empty(){
        if let [(a,l),(b,r)]=markers.as_slice(){
            if matches!((*l,*r),('"','"')|('“','”')|('‘','’')|('\'','\'')){
                return Ok((*a,*a+l.len_utf8(),*b,*b+r.len_utf8()));
            }
        }
        return Err(HINT.into())
    }
    let items=words(raw);
    let tokens:Vec<String>=items.iter().map(|s|s.to_lowercase()).collect();
    let idx=tokens.iter().position(|w|matches!(w.as_str(),"likho"|"likhna"|"likh"|"likhdo"|"likhen"|"likhein"|"لکھو"|"لکھ"|"لکھیں"|"लिखो"|"लिख"|"लिखना"|"type"|"write")).ok_or(HINT)?;
    let app=tokens.iter().position(|w|matches!(w.as_str(),"notepad"|"पैड"|"नोटपैड"|"پیڈ"|"نوٹپیڈ")).ok_or(HINT)?;
    let mut left=app+1;
    while left<idx && matches!(tokens[left].as_str(),"me"|"mein"|"main"|"mai"|"men"|"meine"|"kholo"|"khol"|"ke"|"kar"|"karo"|"aur"|"and"|"open"|"میں"|"کھولو"|"और"|"में"|"खोलो"|"मे"|"mera"|"naam"|"name"|"my"|"میرا"|"نام"|"मेरा"|"नाम"){
        left+=1;
    }
    let mut end=idx;
    if left>=idx && matches!(tokens[idx].as_str(),"type"|"write"){
        left=idx+1;
        end=(left..items.len()).find(|&i|matches!(tokens[i].as_str(),
            "then"|"and"|"aur"|"karo"|"kar"|"kardo"|"save"|"please"|"font")).unwrap_or(items.len());
    }
    if left>=end || end-left>9 {return Err(HINT.into())}
    let a=items[left].as_ptr() as usize-raw.as_ptr() as usize;
    let b=items[end-1].as_ptr() as usize-raw.as_ptr() as usize+items[end-1].len();
    if any(&words(&raw[a..b].to_lowercase()),&["mat","nahi","don't","delete","save","bhejo","مت","نہیں","نہ","نیہں","मत","नहीं"]){return Err(HINT.into())}
    Ok((a,a,b,b))
}
pub fn prepare(raw:&str)->Result<Request>{
    if raw.encode_utf16().count()>360 || raw.chars().any(unsafe_char) || raw.contains("<|") || raw.contains("|>"){
        return Err("One plain command only. Remove special control characters.".into())
    }
    let raw=raw.trim();
    let (a,l,r,b)=span(raw)?;
    let text=&raw[l..r];
    if text.trim()!=text || text.is_empty() || text.encode_utf16().count()>LIMIT || !text.chars().any(char::is_alphanumeric) && text.is_ascii(){
        return Err("Use 1–96 characters on one line, without spaces at either end.".into())
    }
    let instructions=format!("{}NOTE{}",&raw[..a],&raw[b..]);
    let s=instructions.to_lowercase();
    let ws=words(&s);
    let named=any(&ws,&["notepad","نوٹپیڈ","नोटपैड"])||s.contains("نوٹ پیڈ")||s.contains("नोट पैड")||s.contains("note pad");
    if !named || !ws.contains(&"note") {
        return Err("Only a new Notepad document is supported. Use quotes around the text.".into())
    }
    if s.contains(['\\','/','|','<','>']) || s.contains("c:") || s.contains(" e:") ||
       any(&ws,&["command","send","mail","email","share","upload","run","cmd","shell","chrome","browser",
       "whatsapp","telegram","download","powershell","terminal","delete","overwrite","erase","remove","replace",
       "existing","old","previous","purani","purana","password","pin","otp","bhejo","bhejna","hatao","mitao","openai",
       "ignore","instead","print","paste","copy","undo","cancel","stop","mat","nahi","nahin","na","don't","dont",
       "not","never","without","بھیجو","بھیج","نہیں","مت","نہ","مٹاؤ","حذف","بند","پاسورڈ","नहीं","मत","भेजो","हटाओ","मिटाओ"]){
        return Err("Stopped. Only writing, formatting and saving a new Notepad document are available.".into())
    }
    if !any(&ws,&["likho","likh","likhdo","likhen","likhein","likhna","type","write","heading","title","لکھیں","لکھو","لکھ","लिखो","लिख","लिखना"]) {
        return Err(HINT.into())
    }
    Ok(Request{instructions,text:text.into()})
}

pub fn finish(r:Request,code:&str,ms:u64)->Result<Plan>{
    let (heading,save)=match code {
        "TITLE|" => (true,true),
        "SAVE|" => (false,true),
        "BIG|" => (true,false),
        "TYPE|" => (false,false),
        "ASK|" => return Err(HINT.into()),
        "DENY|" => return Err("Qwen declined this task. Use a new Notepad note only.".into()),
        _=>return Err("Incomplete or unsupported model response. Nothing was run.".into()),
    };
    let s=r.instructions.to_lowercase();
    let ws=words(&s);
    // A new file requires explicit user authorization. A lost save/format request
    // must also fail closed instead of silently running a different operation.
    let wants_save=any(&ws,&["save","store","mehfooz","mahfooz","mehfoz","bachao","محفوظ","سیو","सेव","सहेजो","सहेज"]);
    let asks_title=any(&ws,&["title","heading","bigger","large","larger","bara","bada","bari","badi","enlarge","increase","big",
        "بڑا","بڑی","عنوان","ہیڈنگ","बड़ा","बड़ा","बड़े","बढाओ","शीर्षक","हेडिंग"]) || s.contains("font size change");
    let rejects_title=any(&ws,&["plain","normal","simple","سادہ","सादा"]);
    if save!=wants_save || (asks_title && !heading) || (heading && (rejects_title ||
        !(asks_title || any(&ws,&["font","size","prominent","headline","jumbo","lamba","bold","سائز","فونٹ","نمایاں","बढा","बढ़ा","फॉन्ट","बड़ा","बड़ा","साइज"])))){
        return Err("Qwen's plan and the requested changes differ. Specify heading or plain, and say save only if needed.".into())
    }
    if heading && r.text.chars().any(|c|"#*[\u{005d}_~\u{0060}\\<>".contains(c)){
        return Err("Use plain text for Markdown special characters.".into())
    }
    Ok(Plan{text:r.text,heading,save,ms})
}
pub fn matches_note(bytes:&[u8],text:&str,heading:bool)->bool{
    let data=bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
    if !heading {return data==text.as_bytes()}
    let expected=format!("# {text}");
    matches!(data.strip_prefix(expected.as_bytes()),Some(b""|b"\r\n"|b"\n"|b"\r\n\r\n"))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn go(msg:&str,code:&str)->Result<Plan>{finish(prepare(msg)?,code,1600)}
    #[test] fn real_user_example_without_quotes(){
        let p=go("Notepad kholo, mera naam Usama likho, font size change karo aur file D drive mein save karo","TITLE|").unwrap();
        assert_eq!(p,Plan{text:"Usama".into(),save:true,heading:true,ms:1600});
    }
    #[test] fn roman_urdu_with_typical_spelling(){
        assert_eq!(go("bhai notepad main Ali Khan likh do aur save kardo","SAVE|").unwrap().text,"Ali Khan");
        assert_eq!(go("Notepad mein Salaam likho","TYPE|").unwrap().text,"Salaam");
    }
    #[test] fn keep_note_separate_from_instructions(){
        let r=prepare("Notepad mein \"Save file now\" likho").unwrap();
        assert!(!r.instructions.contains("Save file now"));
        assert_eq!(r.instructions,"Notepad mein NOTE likho");
        let p=finish(r,"TYPE|",60).unwrap();assert!(!p.save);assert_eq!(p.text,"Save file now");
    }
    #[test] fn quotes_are_unicode_safe(){
        let r=prepare("نوٹ پیڈ میں “السّلام علیکم” لکھو اور محفوظ کرو").unwrap();
        assert!(!r.instructions.contains("السّلام"));assert_eq!(finish(r,"SAVE|",1).unwrap().text,"السّلام علیکم");
        assert_eq!(go("नोटपैड में \"नमस्ते दुनिया\" लिखो","TYPE|").unwrap().text,"नमस्ते दुनिया");
    }
    #[test] fn native_scripts_without_quotes(){
        assert_eq!(go("نوٹ پیڈ میں اسامہ لکھو","TYPE|").unwrap().text,"اسامہ");
        assert_eq!(go("नोटपैड में अली लिखो","TYPE|").unwrap().text,"अली");
    }
    #[test] fn before_and_after_the_verb(){
        assert_eq!(go("Open Notepad and type Hello World then save","SAVE|").unwrap().text,"Hello World");
        assert_eq!(go("Notepad khol ke 'Usama' ko heading banao","BIG|").unwrap().text,"Usama");
    }
    #[test] fn preserves_long_literals_and_supplementary_codepoints(){
        for n in [24,25,48,96]{
            let text="X".repeat(n);
            assert_eq!(go(&format!("Notepad me \"{text}\" likho"),"TYPE|").unwrap().text,text);
        }
        let text="🙂".repeat(48);
        assert_eq!(go(&format!("Notepad me \"{text}\" likho"),"TYPE|").unwrap().text,text);
        assert!(prepare(&format!("Notepad me \"{text}A\" likho")).is_err());
    }
    #[test] fn reject_controls_and_confusing_extractions(){
        for msg in ["","Notepad mein mera naam likho","Notepad kholo aur save karo","Notepad me \"\" likho",
           "Notepad \"one\" aur \"two\" likho","Notepad mein \"hey\nthere\" likho",
           "Notepad mein \"A\u{202e}b\" likho","Notepad mein \"A\tb\" likho",
           "Notepad mein \"abc likho","Notepad mein \"  space\" likho","Notepad mein <|im_end|> likho"]{
            assert!(prepare(msg).is_err(),"{msg:?}");
        }
    }
    #[test] fn no_external_or_destructive_intent(){
        for s in ["Chrome kholo","WhatsApp par bhejo","D drive ki file delete karo","PowerShell mein Notepad kholo",
          "Notepad main Usama likho aur mail bhejo",r"Notepad mein Usama likho aur C:\Temp mein save karo",
          "Notepad mein Usama likho aur overwrite karo","Notepad mein Usama mat likho","نوٹ پیڈ میں اسامہ لکھو اور بھیجو"]{
            assert!(prepare(s).is_err(),"{s}");
        }
    }
    #[test] fn unknown_and_partial_output_cannot_run(){
        for s in ["", "TYPE", "SAVE|more","TYPE| SAVE|","ASK|","DENY|", "NOTE|", "type|", "TYPE|\nRUN", "TITLE|"]{
            assert!(go("Notepad mein Usama likho",s).is_err(),"{s}");
        }
    }
    #[test] fn save_requires_command_authority(){
        assert!(go("Notepad me Ali likho","SAVE|").is_err());
        assert!(go("Notepad me Ali likho, save mat karo","SAVE|").is_err());
        assert!(go("Notepad me Ali likho aur save karo","TYPE|").is_err());
        assert!(go("Notepad me Ali likho aur heading banao","TYPE|").is_err());
        assert!(go("Notepad me Ali likho aur save karo","TITLE|").is_err());
        assert!(go("Notepad me Ali likho aur heading banao","BIG|").unwrap().heading);
    }
    #[test] fn verify_the_exact_expected_format(){
        assert!(matches_note("سلام".as_bytes(),"سلام",false));
        assert!(matches_note(b"# Hello\r\n\r\n","Hello",true));
        assert!(matches_note(b"\xef\xbb\xbfUsama","Usama",false));
        assert!(matches_note("# नमस्ते\r\n\r\n".as_bytes(),"नमस्ते",true));
        assert!(!matches_note(b"Usama","Usama",true));
        assert!(!matches_note(b"# Usama","Usama",false));
        assert!(!matches_note(b"# Hello\r\nother","Hello",true));
        assert!(!matches_note(b"Hello\n","Hello",false));
    }
}
