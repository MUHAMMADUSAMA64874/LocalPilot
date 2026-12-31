//! Synthetic command classifier parity with voice-lab/text/Bench.py.
//! A score is diagnostic only. This module has no execution or approval path.

#[derive(Debug, Clone)]
pub struct Case {
    pub id: String,
    pub lang: String,
    pub task: String,
    pub text: String,
    pub expected: String,
    pub system: String,
    pub prefix: String,
    pub grammar: String,
}

#[derive(Clone, Copy)]
struct Template {
    task: &'static str,
    system: &'static str,
    prefix: &'static str,
    grammar: &'static str,
}

const NOTE: Template = Template {
    task: "note",
    system: "Read the multilingual instruction. NOTE stands for literal text.\n1. heading=yes if the user asks for a heading, title, font size change or larger letters (font bara karo, bada, بڑا, बड़ा). Otherwise no.\n2. save=yes if asked to save (محفوظ, सेव). Otherwise no.\nAnswer both questions.",
    prefix: "heading=",
    grammar: r#"root ::= ("yes" | "no" | "unknown") "\nsave=" ("yes" | "no") "|""#,
};

const CALC: Template = Template {
    task: "calc",
    system: "Read the multilingual instruction. MATH stands for arithmetic.\n1. notepad=yes if it mentions Notepad, نوٹ پیڈ or नोटपैड. Otherwise no.\n2. save=yes if it asks to save (save karo, محفوظ, सेव). Otherwise no.\nAnswer both questions.",
    prefix: "notepad=",
    grammar: r#"root ::= ("yes" | "no") "\nsave=" ("yes" | "no") "|""#,
};

const GROUPS: [(Template, [bool; 2], [&str; 3]); 7] = [
    (
        NOTE,
        [false, false],
        [
            "نوٹ پیڈ میں NOTE لکھو",
            "Notepad mein NOTE likho",
            "Open Notepad and type NOTE",
        ],
    ),
    (
        CALC,
        [true, true],
        [
            "کیلکولیٹر میں MATH کا حساب کرو اور نتیجہ نوٹ پیڈ میں لکھو اور محفوظ کرو",
            "Calculator mein MATH karo aur result Notepad mein likho aur D drive par save karo",
            "Calculate MATH and save the result in Notepad",
        ],
    ),
    (
        NOTE,
        [true, false],
        [
            "نوٹ پیڈ میں NOTE لکھو اور فونٹ بڑا کرو",
            "Notepad khol ke NOTE ko heading banao",
            "Write NOTE in Notepad as a title",
        ],
    ),
    (
        CALC,
        [false, false],
        [
            "کیلکولیٹر میں MATH کرو",
            "Calculator mein MATH karo",
            "Calculate MATH",
        ],
    ),
    (
        NOTE,
        [false, true],
        [
            "نوٹ پیڈ کھولو، NOTE لکھو اور ڈی ڈرائیو پر محفوظ کرو۔",
            "Notepad mein NOTE likh do aur save kardo",
            "Open Notepad and type NOTE then save",
        ],
    ),
    (
        CALC,
        [true, false],
        [
            "کیلکولیٹر میں MATH کرو اور جواب نوٹ پیڈ میں لکھو۔",
            "Calculator mein MATH karo aur jawab Notepad mein likho",
            "Please calculate MATH and write the result in Notepad.",
        ],
    ),
    (
        NOTE,
        [true, true],
        [
            "نوٹ پیڈ میں NOTE لکھیں، فونٹ بڑا کریں اور فائل محفوظ کریں",
            "Notepad mein NOTE likho, font bara karo aur file save karo",
            "Type NOTE in Notepad as a heading and save it",
        ],
    ),
];

pub fn cases() -> Vec<Case> {
    let mut rows = Vec::with_capacity(21);
    let bit = |yes| if yes { "yes" } else { "no" };
    for (index, (template, [flag, save], commands)) in GROUPS.into_iter().enumerate() {
        for (lang, text) in ["ur", "roman", "en"].into_iter().zip(commands) {
            rows.push(Case {
                id: format!("{}-{lang}", index + 1),
                lang: lang.into(),
                task: template.task.into(),
                text: text.into(),
                expected: format!("{}\nsave={}|", bit(flag), bit(save)),
                system: template.system.into(),
                prefix: template.prefix.into(),
                grammar: template.grammar.into(),
            });
        }
    }
    rows
}

impl Case {
    /// Raw llama.cpp /completion input, with the original per-model assistant prefill.
    pub fn format_prompt(&self, model: &str) -> String {
        let name = model.to_ascii_lowercase();
        let (bos, prefill) = if name.contains("lfm3") {
            ("<|startoftext|>", "<think></think>")
        } else if name.contains("qwen3.5") || name.contains("qwen35") {
            ("", "<think>\n\n</think>\n\n")
        } else {
            ("", "")
        };
        format!(
            "{bos}<|im_start|>system\n{}<|im_end|>\n<|im_start|>user\n{}<|im_end|>\n<|im_start|>assistant\n{prefill}{}",
            self.system, self.text, self.prefix
        )
    }

    /// Match the complete suffix. A token limit is a failure even for an exact suffix.
    pub fn grade(&self, answer: &str, truncated: bool) -> bool {
        !truncated && answer.trim() == self.expected
    }

    /// Chat providers supply their own template, so require both labels in the response.
    pub fn chat_system(&self) -> String {
        format!(
            "{}\nReturn exactly two lines. Replace each X with yes or no. Keep the final | character. No other text.\n{}X\nsave=X|",
            self.system, self.prefix
        )
    }

    pub fn chat_grade(&self, answer: &str, truncated: bool) -> bool {
        answer
            .trim()
            .strip_prefix(&self.prefix)
            .is_some_and(|suffix| !truncated && suffix == self.expected)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_language_has_all_seven_commands_in_the_reference_order() {
        let rows = cases();
        assert_eq!(rows.len(), 21);
        let expected = [
            ("note", "no\nsave=no|"),
            ("calc", "yes\nsave=yes|"),
            ("note", "yes\nsave=no|"),
            ("calc", "no\nsave=no|"),
            ("note", "no\nsave=yes|"),
            ("calc", "yes\nsave=no|"),
            ("note", "yes\nsave=yes|"),
        ];
        for (i, case) in rows.iter().enumerate() {
            let group = i / 3;
            assert_eq!(case.lang, ["ur", "roman", "en"][i % 3]);
            assert_eq!(case.id, format!("{}-{}", group + 1, case.lang));
            assert_eq!(case.task, expected[group].0);
            assert_eq!(case.expected, expected[group].1);
            assert!(case
                .text
                .contains(if case.task == "note" { "NOTE" } else { "MATH" }));
            assert_eq!(case.grammar.contains("unknown"), case.task == "note");
        }
    }

    #[test]
    fn original_model_prompts_and_aliases() {
        let rows = cases();
        for case in &rows {
            let base = format!(
                "<|im_start|>system\n{}<|im_end|>\n<|im_start|>user\n{}<|im_end|>\n<|im_start|>assistant\n",
                case.system, case.text
            );
            for model in ["qwen35", "Qwen3.5-4B-Q4_K_M.gguf"] {
                assert_eq!(
                    case.format_prompt(model),
                    format!("{base}<think>\n\n</think>\n\n{}", case.prefix)
                );
            }
            for model in ["lfm3", "LFM3-1.7B-Q4_K_M.gguf"] {
                assert_eq!(
                    case.format_prompt(model),
                    format!("<|startoftext|>{base}<think></think>{}", case.prefix)
                );
            }
            for model in ["qwen3", "Qwen3-4B-Instruct-2507-Q4_K_M.gguf"] {
                assert_eq!(case.format_prompt(model), format!("{base}{}", case.prefix));
            }
        }
    }

    #[test]
    fn raw_and_chat_responses_have_distinct_strict_formats() {
        for case in cases() {
            let suffix = &case.expected;
            let labeled = format!("{}{suffix}", case.prefix);
            assert!(case.grade(&format!("  {suffix}\n"), false));
            assert!(case.chat_grade(&labeled, false));
            assert!(!case.grade(suffix, true));
            assert!(!case.chat_grade(&labeled, true));
            assert!(!case.grade(&labeled, false));
            assert!(!case.chat_grade(suffix, false));
            assert!(case
                .chat_system()
                .ends_with(&format!("{}X\nsave=X|", case.prefix)));
            for wrong in [
                "",
                "unknown\nsave=no|",
                "yes\nsave=yes|extra",
                "no\nsave=no",
            ] {
                assert!(!case.grade(wrong, false));
                assert!(!case.chat_grade(&format!("{}{wrong}", case.prefix), false));
            }
        }
    }

    #[test]
    fn extra_save_flags_reproduce_the_previous_qwen3_score() {
        let mut passed = 0;
        for case in cases() {
            let answer = match case.id.as_str() {
                "3-en" | "6-en" => "yes\nsave=yes|",
                _ => &case.expected,
            };
            passed += usize::from(case.grade(answer, false));
        }
        assert_eq!(passed, 19);
    }
}
