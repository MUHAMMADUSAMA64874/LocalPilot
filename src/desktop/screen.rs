//! Only canonical integers may leave the Calculator screen reader.
type Result<T> = std::result::Result<T,String>;
fn integer(raw:&str)->Result<i64> {
    let bad="Unexpected Calculator number format";
    let value=raw.replace('−',"-");
    let digits=value.strip_prefix('-').unwrap_or(&value);
    let parts:Vec<_>=digits.split(',').collect();
    if digits.len()>10 || (parts.len()>1 && (parts[0].len()>3 || parts[1..].iter().any(|p|p.len()!=3)))
        || parts.iter().any(|p|p.is_empty() || !p.bytes().all(|c|c.is_ascii_digit())) {
        return Err(bad.into())
    }
    let short=value.replace(',',"");
    let n=short.parse::<i64>().map_err(|_|bad)?;
    if n.to_string()!=short || !(-9999..=99_980_001).contains(&n){return Err(bad.into())}
    Ok(n)
}
pub fn display(label:&str)->Result<i64>{
    integer(label.strip_prefix("Display is ").ok_or("Expected the English Calculator display")?)
}
pub fn confirm(before:i64,answer:&str,after:i64,expected:i64)->Result<String>{
    let proposed=answer.strip_suffix('|').ok_or("Incomplete Qwen display reading")?;
    if before!=expected || after!=before || proposed!=after.to_string(){
        return Err("Screen, Qwen and arithmetic disagree. Transfer cancelled.".into())
    }
    Ok(proposed.to_string())
}
pub fn fresh(old:&[isize],live:&[isize])->Option<isize>{
    let mut windows=live.iter().copied().filter(|h|*h!=0 && !old.contains(h));
    let only=windows.next()?;
    windows.next().is_none().then_some(only)
}
pub fn matches_formula(value:&str,expression:&str)->bool{
    let Some(body)=value.strip_prefix("Expression is ").and_then(|v|v.strip_suffix('=')) else{return false};
    // Some English Calculator builds expose the literal accessibility label
    // "Minus (" for the binary subtraction sign. Keep both operands and '=' mandatory.
    let normalized=body.replace(" Minus ( "," - ").replace('×',"*").replace('÷',"/").replace('−',"-");
    let mut it=normalized.split_whitespace();
    match (it.next().and_then(|x|integer(x).ok()),it.next(),it.next().and_then(|x|integer(x).ok()),it.next()){
        (Some(a),Some(op),Some(b),None)=>format!("{a} {op} {b}")==expression,
        _=>false,
    }
}
#[cfg(test)] mod tests {
    use super::*;
    #[test] fn read_grouped_results(){
        assert_eq!(display("Display is 0"),Ok(0));
        assert_eq!(display("Display is 99,980,001"),Ok(99980001));
        assert_eq!(display("Display is −100"),Ok(-100));
        assert_eq!(display("Display is -1,234"),Ok(-1234));
    }
    #[test] fn reject_locales_errors_and_tricks(){
        for s in ["Display is 1.1","Display is 00","Display is -0","Display is 12,34","Display is 1,0000","Display is 1,,234","Display is 1,23,456","Display is 12 save", "Display is 12\n","Display is 1e2","Display is 1/2","Display is 1 000","Display is +20","Cannot divide by zero","", "Display is 100000000"]{
            assert!(display(s).is_err(),"{s:?}")
        }
    }
    #[test] fn answer_must_be_exact_and_stable(){
        assert_eq!(confirm(1200,"1200|",1200,1200),Ok("1200".into()));
        assert_eq!(confirm(-50,"-50|",-50,-50),Ok("-50".into()));
        for s in ["200","0200|","-200|","200|send","200||","0|","200| ","unknown|"] {assert!(confirm(200,s,200,200).is_err())}
        assert!(confirm(200,"200|",199,200).is_err());
        assert!(confirm(200,"200|",200,201).is_err());
        assert!(confirm(201,"200|",200,200).is_err());
    }
    #[test] fn require_one_new_window(){
        assert_eq!(fresh(&[12],&[12,43]),Some(43));
        assert_eq!(fresh(&[12],&[12]),None);
        assert_eq!(fresh(&[12],&[5,6]),None);
        assert_eq!(fresh(&[],&[0]),None);
    }
    #[test] fn windows_calculator_english_minus_label(){
        assert!(matches_formula("Expression is 150 Minus ( 250=","150 - 250"));
        assert!(!matches_formula("Expression is 150 Minus ( 250=","150 + 250"));
        assert!(!matches_formula("Expression is 150 Minus ( 250=","150 - 150"));
        assert!(!matches_formula("Expression is 150 Minus ( 250 + 2=","150 - 250"));
    }
    #[test] fn equation_not_just_same_answer(){
        assert!(matches_formula("Expression is 125 + 75 =","125 + 75"));
        assert!(matches_formula("Expression is 48 × 7=","48 * 7"));
        assert!(matches_formula("Expression is 1,200 ÷ 6 =","1200 / 6"));
        assert!(!matches_formula("Expression is 126 + 74 =","125 + 75"));
        assert!(!matches_formula("Expression is 125 + 75","125 + 75"));
        assert!(!matches_formula("","0 + 0"));
    }
}
