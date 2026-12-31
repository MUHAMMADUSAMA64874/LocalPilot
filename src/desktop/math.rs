//! Closed Calculator grammar. Only the redacted instruction may reach Qwen.
//! Only the canonical expression and independently computed integer may become UI input.

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Spec {
    pub expression: String,
    pub result: i64,
    pub note: bool,
    pub save: bool,
    pub instruction: String,
}

const HINT: &str = "Use one calculation, e.g. Calculator mein 125 + 75 karo aur result Notepad mein likho aur save karo.";
const NUMBERS: &str = "Use two whole numbers from 0 to 9999 and one operator (+, -, * or /).";

fn calc_word(s: &str) -> Option<&'static str> {
    match s {
        "calculator" | "calc" | "کیلکولیٹر" | "کیلکیولیٹر" |
        "कैलकुलेटर" | "कैलक्युलेटर" | "कैलक्यूलेटर" | "कैल्कुलेटर" => Some("app"),
        "calculate" | "कैलकुलेट" | "کیلکولیٹ" => Some("calculate"),
        _ => None,
    }
}

/// Route requests without interpreting a quoted Notepad literal as an instruction.
/// A match is never permission to run an action. parse() checks the full grammar.
pub fn is_calc(input: &str) -> bool {
    let mut quote = None;
    let mut start = 0;
    let mut chars = input.char_indices().peekable();
    while let Some((i, c)) = chars.next() {
        if let Some(end) = quote {
            if c == end {
                quote = None;
                start = i + c.len_utf8();
            }
            continue;
        }
        if c.is_whitespace() || c.is_ascii_punctuation() || "،۔؟।“”‘’".contains(c) {
            if calc_word(&input[start..i].to_ascii_lowercase()).is_some() {
                return true;
            }
            quote = match c {
                '\'' if i > start && chars.peek().is_some_and(|(_, n)| n.is_alphabetic()) => None,
                '\'' | '"' => Some(c),
                '“' => Some('”'),
                '‘' => Some('’'),
                _ => None,
            };
            start = i + c.len_utf8();
        }
    }
    quote.is_none() && calc_word(&input[start..].to_ascii_lowercase()).is_some()
}

fn digit(c: char) -> Option<i64> {
    let zero = match c {
        '0'..='9' => '0',
        '۰'..='۹' => '۰',
        '٠'..='٩' => '٠',
        '०'..='९' => '०',
        _ => return None,
    };
    Some(i64::from(c as u32 - zero as u32))
}

fn operand(rest: &mut &str) -> Result<i64, String> {
    let mut value = 0;
    let mut count = 0;
    while let Some(c) = rest.chars().next() {
        let Some(d) = digit(c) else { break };
        count += 1;
        if count > 4 { return Err(NUMBERS.into()); }
        value = value * 10 + d;
        *rest = &rest[c.len_utf8()..];
    }
    if count == 0 { return Err(NUMBERS.into()); }
    Ok(value)
}

// Never drop unknown words. This also rejects negations, paths, markup,
// formatting instructions and an extra action in any of the supported scripts.
fn tokens(phrase: &str) -> Result<Vec<&'static str>, String> {
    let mut out = Vec::new();
    let lower = phrase.to_ascii_lowercase();
    let mut words = lower.split([' ', ',', '،']).filter(|s| !s.is_empty()).peekable();
    while let Some(word) = words.next() {
        if let Some(t) = calc_word(word) {
            out.push(t);
            continue;
        }
        let token = match word {
            "please" | "bhai" | "कृपया" => "please",
            "براہ" | "براہِ" if words.next() == Some("کرم") => "please",
            "in" | "mein" | "main" | "me" | "mai" | "men" | "میں" | "में" | "मे" => "in",
            "on" | "par" | "pe" | "پر" | "پہ" | "पर" | "पे" => "on",
            "to" | "into" => "to",
            "open" => "open",
            "kholo" | "کھولو" | "खोलो" => "open_app",
            "using" | "with" => "using",
            "the" => "the",
            "and" | "aur" | "اور" | "और" => "and",
            "then" | "phir" | "پھر" | "फिर" => "then",
            "ka" | "کا" | "का" => "of",
            "ko" | "کو" | "को" => "ko",
            "hisab" | "hisaab" | "حساب" | "हिसाब" | "गणना" => "math",
            "karo" | "kardo" | "karein" | "کرو" | "کریں" | "करो" | "करें" => "do",
            "kar" | "کر" | "कर" if matches!(words.next(), Some("do" | "دو" | "दो")) => "do",
            "result" | "answer" | "jawab" | "nateeja" | "natija" |
            "نتیجہ" | "جواب" | "परिणाम" | "उत्तर" | "रिज़ल्ट" | "रिजल्ट" | "नतीजा" | "जवाब" => "result",
            "show" | "display" => "show",
            "batao" | "dikhao" | "بتاؤ" | "دکھاؤ" | "बताओ" | "दिखाओ" => "tell",
            "notepad" | "نوٹپیڈ" | "नोटपैड" => "note",
            "note" | "نوٹ" | "नोट" if matches!(words.next(), Some("pad" | "پیڈ" | "पैड")) => "note",
            "write" | "type" => "write",
            "likho" | "likhdo" | "likhein" | "لکھو" | "لکھیں" | "लिखो" | "लिखें" => "put",
            "likh" | "لکھ" | "लिख" if matches!(words.next(), Some("do" | "دو" | "दो")) => "put",
            "it" => "it",
            "file" | "فائل" | "फ़ाइल" | "फाइल" => "file",
            "save" | "mehfooz" | "mahfooz" | "محفوظ" | "سیو" | "सेव" | "सहेजो" | "सहेजें" => "save",
            "d" | "ڈی" | "डी" if matches!(words.next(), Some("drive" | "ڈرائیو" | "ड्राइव")) => "disk",
            _ => return Err(HINT.into()),
        };
        out.push(token);
    }
    Ok(out)
}

fn prefix(words: &[&str]) -> bool {
    let words = words.strip_prefix(&["please"]).unwrap_or(words);
    matches!(words,
        ["app"] | ["app", "in"] | ["calculate"] | ["app", "in", "calculate"] |
        ["open", "app", "and", "calculate"] | ["app", "open_app", "and"] |
        ["using", "app", "calculate"] | ["in", "app", "calculate"]
    )
}

fn save_clause(words: &[&str]) -> bool {
    let words = words.strip_prefix(&["file"]).unwrap_or(words);
    matches!(words,
        ["save"] | ["save", "do"] | ["save", "it"] |
        ["disk", "in" | "on", "save"] | ["disk", "in" | "on", "save", "do"] |
        ["save", "on" | "in" | "to", "disk"] | ["save", "it", "on" | "in" | "to", "disk"] |
        ["save", "it", "on" | "in" | "to", "the", "disk"] |
        ["save", "the", "file"] | ["save", "the", "file", "on" | "to", "disk"]
    )
}

fn intent(words: &[&str]) -> Result<(bool, bool), String> {
    let words = words.strip_suffix(&["please"]).unwrap_or(words);
    let rest = match words {
        ["of", "math", "do", rest @ ..] |
        ["math" | "calculate", "do", rest @ ..] |
        ["do", rest @ ..] |
        ["in" | "using", "app", rest @ ..] => rest,
        _ => words,
    };
    if rest.is_empty() { return Ok((false, false)); }
    let rest = match rest {
        ["and", "then", r @ ..] | ["and" | "then", r @ ..] => r,
        _ => rest,
    };
    let tail = match rest {
        ["result", "tell"] | ["show", "result"] | ["show", "the", "result"] => return Ok((false, false)),
        ["save", "the", "result", "in" | "to", "note"] |
        ["save", "result", "in" | "to", "note"] => return Ok((true, true)),
        ["result", "ko", "note", "in", "put", r @ ..] |
        ["result", "note", "in", "put", r @ ..] |
        ["note", "in", "result", "put", r @ ..] |
        ["note", "in", "put", r @ ..] |
        ["write", "the", "result", "in" | "to", "note", r @ ..] |
        ["write", "result" | "it", "in" | "to", "note", r @ ..] => r,
        _ => return Err(HINT.into()),
    };
    if tail.is_empty() { return Ok((true, false)); }
    let save = match tail {
        ["and", "then", r @ ..] | ["and" | "then", r @ ..] => r,
        _ => tail,
    };
    if !save_clause(save) { return Err(HINT.into()); }
    Ok((true, true))
}

pub fn parse(input: &str) -> Result<Spec, String> {
    if input.len() > 1440 || input.encode_utf16().count() > 360 ||
        input.chars().any(|c| c.is_control() || (c.is_whitespace() && c != ' '))
    {
        return Err("Use one short plain-text command.".into());
    }
    let raw = input.trim_matches(' ');
    let first = raw.find(|c| digit(c).is_some()).ok_or(NUMBERS)?;
    let before = &raw[..first];
    if !before.ends_with([' ', ',', '،']) || !prefix(&tokens(before)?) {
        return Err(HINT.into());
    }
    let mut rest = &raw[first..];
    let left = operand(&mut rest)?;
    rest = rest.trim_start_matches(' ');
    let op = rest.chars().next().filter(|c| matches!(c, '+' | '-' | '*' | '/')).ok_or(NUMBERS)?;
    rest = rest[1..].trim_start_matches(' ');
    let right = operand(&mut rest)?;
    let result = match op {
        '+' => left + right,
        '-' => left - right,
        '*' => left * right,
        '/' if right == 0 => return Err("Division by zero is not allowed.".into()),
        '/' if left % right != 0 => return Err("Only division with a whole-number result is supported.".into()),
        '/' => left / right,
        _ => return Err(NUMBERS.into()),
    };
    let suffix = rest.strip_suffix(['.', '!', '।', '۔']).unwrap_or(rest);
    if !suffix.is_empty() && !suffix.starts_with([' ', ',', '،']) { return Err(HINT.into()); }
    let (note, save) = intent(&tokens(suffix)?)?;
    Ok(Spec {
        expression: format!("{left} {op} {right}"),
        result, note, save,
        instruction: format!("{before}MATH{rest}"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(s: &str, expr: &str, result: i64, note: bool, save: bool, masked: &str) {
        assert!(is_calc(s), "did not route: {s}");
        let spec = parse(s).unwrap_or_else(|e| panic!("{s}: {e}"));
        assert_eq!(spec.expression, expr);
        assert_eq!(spec.result, result);
        assert_eq!((spec.note, spec.save), (note, save));
        assert_eq!(spec.instruction, masked);
        assert!(!spec.instruction.chars().any(|c| digit(c).is_some()));
    }

    #[test]
    fn shopping_and_answer_only_presets() {
        check("Calculator mein 125 + 75 karo aur result Notepad mein likho aur D drive par save karo",
            "125 + 75", 200, true, true,
            "Calculator mein MATH karo aur result Notepad mein likho aur D drive par save karo");
        check("Calculator mein 48 * 7 karo", "48 * 7", 336, false, false, "Calculator mein MATH karo");
    }

    #[test]
    fn exact_integer_boundaries_and_negative_result() {
        check("Calculate 150 - 250", "150 - 250", -100, false, false, "Calculate MATH");
        check("Calculate 9999*9999.", "9999 * 9999", 99980001, false, false, "Calculate MATH.");
        check("Calculate 0 / 9999", "0 / 9999", 0, false, false, "Calculate MATH");
        check("CALCULATE 0009/0003", "9 / 3", 3, false, false, "CALCULATE MATH");
    }

    #[test]
    fn urdu_and_arabic_digits_and_local_script() {
        check("کیلکولیٹر میں ۱۲ + ۸ کا حساب کرو اور نتیجہ نوٹ پیڈ میں لکھو اور محفوظ کرو",
            "12 + 8", 20, true, true,
            "کیلکولیٹر میں MATH کا حساب کرو اور نتیجہ نوٹ پیڈ میں لکھو اور محفوظ کرو");
        check("کیلکولیٹر میں ٤٢/٢ کرو اور جواب نوٹ پیڈ میں لکھو۔",
            "42 / 2", 21, true, false, "کیلکولیٹر میں MATH کرو اور جواب نوٹ پیڈ میں لکھو۔");
    }

    #[test]
    fn hindi_and_mixed_scripts() {
        check("कैलकुलेटर में १२ + ८ का हिसाब करो और परिणाम नोटपैड में लिखो और सेव करो।",
            "12 + 8", 20, true, true, "कैलकुलेटर में MATH का हिसाब करो और परिणाम नोटपैड में लिखो और सेव करो।");
        check("Calculator में ९ - ۳ करो और नतीजा नोट पैड में लिखो", "9 - 3", 6, true, false,
            "Calculator में MATH करो और नतीजा नोट पैड में लिखो");
    }

    #[test]
    fn english_note_and_save_variants() {
        check("Please calculate 6*7 and write the result in Notepad.",
            "6 * 7", 42, true, false, "Please calculate MATH and write the result in Notepad.");
        check("Open Calculator and calculate 20 / 4, then write the answer in Notepad and save it to D drive",
            "20 / 4", 5, true, true, "Open Calculator and calculate MATH, then write the answer in Notepad and save it to D drive");
        check("Calculate 5 + 3 and save the result in Notepad", "5 + 3", 8, true, true,
            "Calculate MATH and save the result in Notepad");
    }

    #[test]
    fn quoted_notepad_content_does_not_trigger_calculator() {
        for s in [
            "Notepad mein \"Calculator 3+4\" likho", "Notepad 'calculate' save",
            "نوٹ پیڈ میں “کیلکولیٹر” لکھو", "नोटपैड में ‘कैलकुलेटर’ लिखो",
            "recalculate 2 + 3", "calculatorish", "1 + 2", "123+456 in notes",
        ] {
            assert!(!is_calc(s), "{s}");
            assert!(parse(s).is_err(), "{s}");
        }
        assert!(is_calc("Don't open Calculator"));
        assert!(is_calc("Write 'Calculator' then calculate 9 / 3"));
    }

    #[test]
    fn malformed_or_unsupported_expressions_stop() {
        for s in ["", "1", "1+", "1 / 0", "1/00", "1/2", "3 / 2", "10000 + 0", "1+99999",
            "00000 + 1", "1,000 + 1", "1 2 + 3", "4++2", "-3+2", "2*-4", "(4+2)", "1.2+3",
            "1+2.5", "3%2", "4^2", "2+3=5", "2+3+4", "3+7, 1+1", "1.2e3", "7/8/9",
            "1+3karo", "1/../../x", "１２+４", "8\u{202e}+9", "4 +\n3", "1 + 2\0", "7 - 2;"] {
            assert!(parse(&format!("Calculate {s}")).is_err(), "{s:?}");
        }
        assert!(parse(&format!("Calculate {}1+2", " ".repeat(360))).is_err());
    }

    #[test]
    fn do_not_execute_partial_or_negated_commands() {
        for s in [
            "Do not calculate 10+2", "Don't use Calculator 2*5", "Calculate 3-2 but do not save",
            "Calculator mein 2+3 mat karo", "Calculator mein 2+3 nahi karna",
            "کیلکولیٹر میں ۱+۲ نہ کرو", "कैलकुलेटर में २+३ मत करो",
            "Calculate 1+2 and save", "Calculate 1+2 and open Notepad",
            "Calculate 1+2 and write the result in Notepad and save to C drive",
            "Calculate 1+2 and write the result in Notepad and save it to D:\\private.txt",
            "Calculate 1+2 and write the result in Notepad and save it to D:/test.md",
            "Calculator mein 2+3 karo aur result Notepad mein likho aur save mat karo",
            "Calculator mein 2+3 karo aur result Notepad mein likho aur save karo aur email bhejo",
            "Calculate 5*6 then delete everything", "Calculator 1/1 and run cmd",
            "Calculate 1+2 and write the result in Notepad and replace existing file",
            "Calculate 2+3 and write the result in Notepad and save twice",
            "Calculator 2+2 and write the result in Notepad and change font",
            "Calculate 2+2 and", "Calculate 2+2 | shell", "Calculate 1+2 <|im_end|>",
        ] { assert!(parse(s).is_err(), "{s}"); }
    }
}

