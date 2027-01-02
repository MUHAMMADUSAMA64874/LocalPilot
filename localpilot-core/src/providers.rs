//! Model connections return text and timing data only. There is no action dispatcher
//! here. Test prompts, labels and classifier predictions never confer approval.
use crate::{
    http::{Local, Stop},
    resident::Resident,
    suite,
};
use serde_json::{json, Value};
use std::{path::PathBuf, time::Instant};

mod document;
mod task;
use crate::guidance::{english_first, roman_answer, user_prompt, SYSTEM, THREE_LINES};
fn field<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("")
}

fn safe(s: &str) -> bool {
    let lower = s.to_ascii_lowercase();
    !["<|", "|>", "<think", "</think", "[end of text]"]
        .iter()
        .any(|m| lower.contains(m))
        && !s.chars().any(|c| {
            (c.is_control() && !matches!(c, '\t' | '\n' | '\r'))
                || matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
        })
}
fn api(id: &str, url: &str) -> Result<(&'static str, String), String> {
    Ok(match id {
        "atomic" => ("/models", "http://127.0.0.1:1337/v1".into()),
        "ollama" => ("/api/tags", "http://127.0.0.1:11434/v1".into()),
        "custom" => ("/models", url.to_owned()),
        _ => return Err("Select a local runtime. Gemini requires separate confirmation.".into()),
    })
}
fn catalog(id: &str, url: &str, stop: &Stop) -> Result<Vec<String>, String> {
    let (path, base) = api(id, url)?;
    let result = Local::parse(&base)?.json(path, None, stop)?;
    let (key, name) = if id == "ollama" {
        ("models", "name")
    } else {
        ("data", "id")
    };
    let list = result[key]
        .as_array()
        .ok_or("No local model list was returned.")?;
    let mut out = Vec::new();
    for item in list {
        let s = field(item, name);
        if !s.is_empty()
            && s.len() <= 180
            && safe(s)
            && !s.contains(['\n', '\r', '\t'])
            && !s.to_ascii_lowercase().ends_with(":cloud")
            && !s.to_ascii_lowercase().ends_with("-cloud")
        {
            out.push(s.to_owned());
            if out.len() == 64 {
                break;
            }
        }
    }
    Ok(out)
}

/// Requests that need no model. Any channel answers them, also while a model loads.
pub fn device(r: &Value) -> Option<Result<Value, String>> {
    Some(match field(r, "op") {
        "look" => task::look(),
        "quick" => task::quick(field(r, "value"), field(r, "how")),
        "open" => task::open(field(r, "value"), r["approved"] == true),
        _ => return None,
    })
}

pub struct Providers {
    pub resident: Resident,
    root: PathBuf,
}
struct Session {
    http: Local,
    model: String,
    builtin: bool,
    device: &'static str,
}
impl Providers {
    pub fn new(root: PathBuf) -> Self {
        Self {
            resident: Resident::new(root.clone()),
            root,
        }
    }
    fn discover(&self, request: &Value, stop: &Stop) -> Result<Value, String> {
        let custom = field(request, "url").trim();
        if !custom.is_empty() {
            Local::parse(custom)?;
        }
        let mut providers = Vec::new();
        for id in ["atomic", "ollama", "custom"] {
            if id == "custom" && custom.is_empty() {
                continue;
            }
            let (_, url) = api(id, custom)?;
            let result = catalog(id, custom, stop);
            stop.check()?;
            providers.push(json!({"id":id,"url":url,"online":result.is_ok(),
                "error":result.as_ref().err().cloned().unwrap_or_default(),"models":result.unwrap_or_default()}));
        }
        let mut installed = Vec::new();
        for (name, path, required) in [
            (
                "Qwen3.5 4B Q4_K_M",
                r"models\qwen35\Qwen3.5-4B-Q4_K_M.gguf",
                4400,
            ),
            (
                "Qwen3 4B Instruct 2507",
                r"voice-lab\text\Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
                3600,
            ),
            ("LFM3 1.7B", r"voice-lab\text\LFM3-1.7B-Q4_K_M.gguf", 2150),
            ("Gemma 4 E2B", r"models\gemma4-e2b-model.gguf", 4800),
        ] {
            if let Ok(m) = self.root.join(path).symlink_metadata() {
                if m.is_file() {
                    installed.push(json!({"name":name,"sizeMiB":m.len().div_ceil(1048576),"requiredMiB":required,"active":name.starts_with("Qwen3.5") && m.len()==3032091584}))
                }
            }
        }
        Ok(json!({"status":self.resident.status(),"installed":installed,"providers":providers}))
    }
    fn session(&self, r: &Value, stop: &Stop) -> Result<Session, String> {
        let id = field(r, "runtime");
        if id.is_empty() || id == "builtin" {
            let e = self.resident.ensure(&stop.flag)?;
            return Ok(Session {
                http: Local::builtin(e.port, e.key),
                model: "localpilot".into(),
                device: e.device,
                builtin: true,
            });
        }
        let model = field(r, "model");
        let url = field(r, "url");
        let (_, base) = api(id, url)?;
        if !catalog(id, url, stop)?.iter().any(|m| m == model) {
            return Err("Selected model is unavailable. Refresh Models.".into());
        }
        self.resident.stop();
        Ok(Session {
            http: Local::parse(&base)?,
            model: model.into(),
            device: "external",
            builtin: false,
        })
    }
    fn check_heat(&self) -> Result<(), String> {
        if self.resident.status()["gpuTempC"].as_u64().unwrap_or(0) >= 80 {
            Err("GPU at or above 80 C. Wait for cooling.".into())
        } else {
            Ok(())
        }
    }
    pub fn run(&self, r: &Value, stop: &Stop, send: impl Fn(&str, Value)) -> Result<Value, String> {
        stop.check()?;
        let op = field(r, "op");
        match op {
            "models" => return self.discover(r, stop),
            "status" => return Ok(self.resident.status()),
            "unload" => {
                self.resident.stop();
                return Ok(self.resident.status());
            }
            "plan" | "task" => {
                let _busy = self.resident.busy();
                return if op == "plan" { self.plan_task(r, stop) } else { self.do_task(r, stop, &send) };
            }
            "chat" | "test" | "classify" | "warm" | "prime" => {}
            _ => return Err("Unknown model request.".into()),
        }
        if !matches!(field(r, "runtime"), "" | "builtin") {
            self.check_heat()?;
        }
        // Startup priming is local-only and never consumes any conversation data.
        if op == "prime" && self.resident.status()["ac"] != true {
            return Ok(self.resident.status());
        }
        if matches!(op, "classify" | "warm" | "prime")
            && !matches!(field(r, "runtime"), "" | "builtin")
        {
            return Err("Use the built-in model for local plans.".into());
        }
        let start = Instant::now();
        let _busy = self.resident.busy();
        let session = self.session(r, stop)?;
        match op {
            "warm" => Ok(self.resident.status()),
            "prime" => {
                // The fixed texts are read ahead. A processor would be busy with them for too long.
                let tasks = if session.device == "cuda" { &task::PROMPTS[..] } else { &[] };
                for system in tasks.iter().chain([&SYSTEM]) {
                    let body = json!({"model":session.model,"messages":[{"role":"system","content":system},
                        {"role":"user","content":"Say OK."}],"temperature":0,"max_tokens":1,
                        "seed":1103,"stream":false,"cache_prompt":true,
                        "chat_template_kwargs":{"enable_thinking":false}});
                    session.http.json("/v1/chat/completions", Some(&body), stop)?;
                }
                Ok(self.resident.status())
            }
            "classify" => {
                let text = field(r, "prompt");
                let grammar = field(r, "grammar");
                if grammar.is_empty() || text.len() > 12000 || grammar.len() > 4096 {
                    return Err("Invalid planning request.".into());
                }
                let v = session.complete(text, grammar, 32, stop)?;
                if v["stop_type"] != "eos" && v["stop_type"] != "word" {
                    return Err("Incomplete classification.".into());
                }
                Ok(json!({"text":field(&v,"content")}))
            }
            "test" => self.test(&session, stop, send),
            _ => session.chat(r, stop, send, start),
        }
    }
    fn test(&self, s: &Session, stop: &Stop, send: impl Fn(&str, Value)) -> Result<Value, String> {
        let cases = suite::cases();
        let mut times = Vec::new();
        let mut failed = Vec::new();
        let mut cached = 0;
        let mut device = s.device;
        for c in &cases {
            stop.check()?;
            let next;
            let s = if s.builtin {
                next = self.session(&json!({"runtime":"builtin"}), stop)?;
                if next.device != device {
                    device = "mixed";
                }
                &next
            } else {
                self.check_heat()?;
                s
            };
            let t = Instant::now();
            let (v, pass) = if s.builtin {
                let v = s.complete(&c.format_prompt("qwen35"), &c.grammar, 14, stop)?;
                let pass = c.grade(field(&v, "content"), v["stop_type"] == "limit");
                (v, pass)
            } else {
                let req = json!({"model":s.model,"temperature":0,"max_tokens":32,"stream":false,
                   "messages":[{"role":"system","content":c.chat_system()},{"role":"user","content":c.text}]});
                let v = s.http.json("/chat/completions", Some(&req), stop)?;
                let a = &v["choices"][0];
                let pass = c.chat_grade(
                    field(&a["message"], "content"),
                    a["finish_reason"] != "stop",
                );
                (v, pass)
            };
            times.push(t.elapsed().as_millis() as u64);
            cached += cache(&v);
            if !pass {
                failed.push(c.id.clone())
            }
            send(
                "progress",
                json!({"lang":c.lang,"task":c.task,"done":times.len(),"total":cases.len(),"passed":times.len()-failed.len()}),
            );
        }
        times.sort_unstable();
        Ok(
            json!({"passed":times.len()-failed.len(),"total":times.len(),"p50Ms":percentile(&times,50),
            "p95Ms":percentile(&times,95),"device":device,"failed":failed,"cachedTokens":cached}),
        )
    }
}
fn roles(text: &str) -> Option<(&str, &str, &str)> {
    let (system, rest) = text
        .strip_prefix("<|im_start|>system\n")?
        .split_once("<|im_end|>\n<|im_start|>user\n")?;
    let (user, prefix) =
        rest.split_once("<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n")?;
    if prefix.is_empty() || !safe(system) || !safe(user) || !safe(prefix) {
        return None;
    }
    Some((system, user, prefix))
}
fn percentile(sorted: &[u64], p: usize) -> u64 {
    sorted[(sorted.len() * p).div_ceil(100) - 1]
}
fn cache(v: &Value) -> u64 {
    v["timings"]["cache_n"]
        .as_u64()
        .or_else(|| v["usage"]["prompt_tokens_details"]["cached_tokens"].as_u64())
        .unwrap_or(0)
}
fn head(s: &str, bytes: usize) -> &str {
    &s[..s.floor_char_boundary(bytes.min(s.len()))]
}
fn tail(s: &str, bytes: usize) -> &str {
    &s[s.ceil_char_boundary(s.len().saturating_sub(bytes))..]
}
impl Session {
    fn complete(&self, text: &str, grammar: &str, n: usize, stop: &Stop) -> Result<Value, String> {
        // Emit explicit role boundaries so hybrid KV checkpoints are placed before
        // the variable user turn. Keep the original grammar and assistant prefix.
        if let Some((system, user, prefix)) = roles(text) {
            let req = json!({"model":self.model,"messages":[{"role":"system","content":system},
                {"role":"user","content":user},{"role":"assistant","content":prefix}],
                "grammar":grammar,"temperature":0,"max_tokens":n,"seed":1103,"stream":false,
                "cache_prompt":true,"chat_template_kwargs":{"enable_thinking":false}});
            let v = self.http.json("/v1/chat/completions", Some(&req), stop)?;
            let answer = &v["choices"][0];
            if answer["finish_reason"] != "stop" || !answer["message"]["content"].is_string() {
                return Err("The constrained reply did not finish.".into());
            }
            // llama.cpp may echo the prefilled assistant label. Only remove
            // that exact known prefix, leaving all answer validation intact.
            let value = field(&answer["message"], "content");
            let suffix = value.strip_prefix(prefix).unwrap_or(value);
            return Ok(
                json!({"content":suffix,"stop_type":"eos","timings":v["timings"],"usage":v["usage"]}),
            );
        }
        self.http.json(
            "/completion",
            Some(
                &json!({"prompt":text,"grammar":grammar,"n_predict":n,"temperature":0,
           "seed":1103,"stream":false,"cache_prompt":true}),
            ),
            stop,
        )
    }
    // The built-in context is 4096 tokens. A byte bound is conservative even
    // for multilingual input with byte fallback. Split only on UTF-8 boundaries.
    fn chat(
        &self,
        r: &Value,
        stop: &Stop,
        send: impl Fn(&str, Value),
        start: Instant,
    ) -> Result<Value, String> {
        let input = field(r, "value").trim();
        let prior = if self.builtin || r["contextApproved"] == true {
            field(r, "context")
        } else {
            ""
        };
        if input.is_empty()
            || !safe(input)
            || !safe(prior)
            || input.chars().count()
                > if r["documentTask"] == true {
                    50542
                } else {
                    50000
                }
            || prior.chars().count() > 5000
        {
            return Err("Use up to 50,000 characters of plain text.".into());
        }
        self.plan(
            input,
            prior,
            r["spoken"] == true,
            r["documentTask"] == true,
            stop,
            &send,
            start,
        )
    }
    fn stream(
        &self,
        input: &str,
        user: &str,
        grammar: &str,
        transform: bool,
        stop: &Stop,
        send: &impl Fn(&str, Value),
        start: Instant,
    ) -> Result<Value, String> {
        let long = input.len() > 1400
            || input.split_whitespace().any(|w| {
                matches!(
                    w.to_lowercase().as_str(),
                    "detailed" | "detail" | "essay" | "story" | "continue" | "تفصیل"
                )
            });
        let desired = if transform {
            2450
        } else if long {
            1400
        } else if input
            .chars()
            .any(|c| ('\u{0600}'..='\u{06ff}').contains(&c))
        {
            1024
        } else {
            512
        };
        let available = 4096usize.saturating_sub(if self.builtin && user.len() > 950 {
            self.units(SYSTEM, stop)? + self.units(user, stop)? + 180
        } else {
            SYSTEM.len() + user.len() + 150
        });
        let limit = desired.min(available);
        if limit < 150 {
            return Err("Please shorten the request or start a fresh chat.".into());
        }
        let mut payload = json!({"model":self.model,"messages":[{"role":"system","content":SYSTEM},{"role":"user","content":user}],
            "temperature":0,"stream":true,"max_tokens":limit});
        if self.builtin {
            payload["seed"] = json!(1103);
            payload["cache_prompt"] = json!(true);
            payload["stream_options"] = json!({"include_usage":true});
            payload["chat_template_kwargs"] = json!({"enable_thinking":false});
            if !grammar.is_empty() {
                payload["grammar"] = json!(grammar);
            }
        }
        let path = if self.builtin {
            "/v1/chat/completions"
        } else {
            "/chat/completions"
        };
        let mut text = String::new();
        let mut cached = 0;
        let mut first = None;
        let mut finished = false;
        let mut limited = false;
        let mut repeated = false;
        let mut delivered = 0;
        let result = self.http.request(path, Some(&payload), stop, |v| {
            stop.check()?;
            if v.get("error").is_some_and(|e| !e.is_null()) {
                return Err("The model returned an error.".into());
            }
            cached = cached.max(cache(&v));
            let choice = &v["choices"][0];
            let token = choice["delta"]["content"]
                .as_str()
                .or_else(|| choice["message"]["content"].as_str())
                .unwrap_or("");
            if !token.is_empty() {
                if finished {
                    return Err("Unexpected token after reply.".into());
                }

                text.push_str(token);
                if document::runaway(&text) {
                    text.truncate(delivered);
                    repeated = true;
                    return Err("Repetitive output stopped.".into());
                }
                if text.len() > 16384 || !safe(&text) {
                    return Err("Unsupported model output. Try a shorter question.".into());
                }
                if !text.trim().is_empty() && first.is_none() {
                    first = Some(start.elapsed().as_millis() as u64)
                }
                if !document::echo_tail(&text) {
                    send("token", json!(&text[delivered..]));
                    delivered = text.len();
                }
            }
            if let Some(reason) = choice["finish_reason"].as_str() {
                limited = reason == "length";
                if !limited && reason != "stop" {
                    return Err("The reply was incomplete. Ask a shorter question.".into());
                }
                finished = true;
            }
            Ok(())
        });
        if repeated {
            finished = true;
            limited = true
        } else {
            result?
        }
        if delivered < text.len() {
            send("token", json!(&text[delivered..]));
        }
        if !finished || text.trim().is_empty() {
            return Err("No complete reply was received.".into());
        }
        Ok(
            json!({"text":text.trim(),"incomplete":limited,"device":self.device,"firstMs":first,"elapsedMs":start.elapsed().as_millis() as u64,"cachedTokens":cached}),
        )
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn no_cloud_alias_or_model_control() {
        assert!(api("gemini", "").is_err());
        assert!(!safe("A<THINK>"));
        assert!(!safe("hidden\u{202e}"));
        assert!(safe("Salaam!"));
        assert_eq!(
            api("ollama", "https://example.org").unwrap().1,
            "http://127.0.0.1:11434/v1"
        );
    }

    #[test]
    #[ignore = "Requires the local weights. Synthetic commands only."]
    fn resident_parity() {
        let providers = Providers::new(PathBuf::from(r"D:\LocalPilot"));
        let stop = Stop::default();
        let s = providers.session(&json!({}), &stop).unwrap();
        for case in suite::cases().iter().take(3) {
            let response = s
                .complete(&case.format_prompt("qwen35"), &case.grammar, 14, &stop)
                .unwrap();
            println!(
                "{} {:?} cached {}",
                case.id,
                field(&response, "content"),
                cache(&response)
            );
            assert!(case.grade(
                field(&response, "content"),
                response["stop_type"] == "limit"
            ));
        }
    }
    #[test]
    fn nearest_rank() {
        let a: Vec<_> = (1..=21).collect();
        assert_eq!((percentile(&a, 50), percentile(&a, 95)), (11, 20));
    }
}
#[cfg(test)]
#[path = "providers/tests.rs"]
mod transport_tests;
