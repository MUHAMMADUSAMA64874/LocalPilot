//! Does a task in other apps. Look at the top window, let the local model choose one
//! step, do it, look again. Code decides what may run. Text on the screen never does.
use super::*;
use crate::guidance::{hints, transliterated};
use std::{
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::Duration,
};
mod apps;
mod screen;
mod steps;
use screen::{Desk, Screen};
use steps::Step;

const TURNS: usize = 24;

/// The controls of the top window, as the model sees them.
pub fn look() -> Result<Value, String> {
    let start = Instant::now();
    let screen = Desk::open()?.read("")?;
    Ok(json!({"app":screen.app,"title":screen.title,"text":screen.text(),"ms":start.elapsed().as_millis() as u64}))
}

/// Finds an installed app by its spoken name. Opens it once the user has agreed.
pub fn open(name: &str, approved: bool) -> Result<Value, String> {
    let list = Desk::open().map(|_| apps::list())?;
    let app = &list[find(name, &list)?];
    if approved {
        apps::open(app)?;
    }
    Ok(json!({"name":app.name}))
}

fn find(name: &str, list: &[apps::App]) -> Result<usize, String> {
    let found = steps::app(name, list.iter().map(|a| a.name.as_str())).ok_or("No installed app has that name.")?;
    Ok(found)
}

fn act(desk: &Desk, screen: &Screen, step: &Step) -> Result<(), String> {
    match step {
        Step::Open(name) => {
            if let Some(why) = steps::closed(name, "") {
                return Err(why.into());
            }
            let list = apps::list();
            let found = find(name, &list)?;
            if let Some(why) = steps::closed(&list[found].name, "") {
                return Err(why.into());
            }
            apps::open(&list[found])
        }
        Step::Web(words) => apps::search(words),
        Step::Click(id) => desk.press(screen, *id),
        Step::Type(id, text) => desk.fill(screen, *id, text, false),
        Step::Enter(id, text) => desk.fill(screen, *id, text, true),
        Step::Key(key) => desk.key(screen, key),
        Step::Scroll(down) => desk.scroll(screen, *down),
        Step::Done(_) | Step::Ask(_) => Ok(()),
    }
}

// Waits until the window has changed and stands still. An app needs longer to start.
fn settle(desk: &Desk, task: &str, before: &Screen, starting: bool, stop: &Stop) -> Result<Screen, String> {
    let begun = Instant::now();
    let most = Duration::from_millis(if starting { 9000 } else { 900 });
    let old = before.text();
    thread::sleep(Duration::from_millis(90));
    let mut last = desk.read(task)?;
    loop {
        stop.check()?;
        let changed = last.window != before.window || !starting && (last.title != before.title || last.text() != old);
        if begun.elapsed() > if changed { most + Duration::from_millis(1200) } else { most } {
            return Ok(last);
        }
        thread::sleep(Duration::from_millis(if changed { 110 } else { 160 }));
        let next = desk.read(task)?;
        let still = next.window == last.window && next.text() == last.text();
        last = next;
        if changed && still && !last.controls.is_empty() {
            return Ok(last);
        }
    }
}

impl Providers {
    fn reply(&self, system: &str, user: &str, grammar: &str, stop: &Stop) -> Result<String, String> {
        // Checked again for every step. A hot or busy GPU hands over to the processor.
        let session = self.session(&json!({"runtime":"builtin"}), stop)?;
        let body = json!({"model":session.model,"messages":[{"role":"system","content":system},{"role":"user","content":user}],
            "grammar":grammar,"temperature":0,"max_tokens":220,"seed":1103,"stream":false,"cache_prompt":true,"id_slot":0,
            "chat_template_kwargs":{"enable_thinking":false}});
        let v = session.http.json("/v1/chat/completions", Some(&body), stop)?;
        let answer = &v["choices"][0];
        if answer["finish_reason"] != "stop" {
            return Err("The model did not finish the step. Try again.".into());
        }
        Ok(field(&answer["message"], "content").to_owned())
    }

    /// The task in English, or null when the user only wants to talk.
    pub(super) fn plan_task(&self, r: &Value, stop: &Stop) -> Result<Value, String> {
        let text = field(r, "value").trim();
        if text.is_empty() || text.len() > 1200 || !safe(text) {
            return Err("Use a shorter task.".into());
        }
        let hints = if transliterated(text) { hints(text) } else { String::new() };
        let (user, grammar) = steps::plan(text, &hints);
        let reply = self.reply("You sort requests for a PC assistant.", &user, grammar, stop)?;
        Ok(json!({"task":steps::planned(&reply)}))
    }

    pub(super) fn do_task(&self, r: &Value, stop: &Stop, send: &impl Fn(&str, Value)) -> Result<Value, String> {
        let over = AtomicBool::new(false);
        // Esc stops a task in any window. The task's own Esc does not count.
        let own = AtomicBool::new(false);
        screen::escape();
        thread::scope(|s| {
            s.spawn(|| {
                while !over.load(Ordering::Acquire) {
                    if screen::escape() && !own.load(Ordering::Acquire) {
                        stop.cancel();
                    }
                    thread::sleep(Duration::from_millis(40));
                }
            });
            let result = self.steps(r, stop, send, &own);
            over.store(true, Ordering::Release);
            result
        })
    }

    fn steps(&self, r: &Value, stop: &Stop, send: &impl Fn(&str, Value), own: &AtomicBool) -> Result<Value, String> {
        let task = field(r, "value").trim();
        if task.is_empty() || task.len() > 1200 || !safe(task) {
            return Err("Use a shorter task.".into());
        }
        let mut history: Vec<String> = r["history"].as_array().into_iter().flatten().filter_map(|h| h.as_str().map(Into::into)).collect();
        let desk = Desk::open()?;
        let mut screen = desk.read(task)?;
        let mut banned = None;
        let mut stuck = 0;
        let mut approved = self.approved(r, &screen)?;
        let (mut looked, mut thought) = (0, 0);
        for _ in 0..TURNS {
            stop.check()?;
            let closed = steps::closed(&screen.app, &screen.title);
            let (why, mut step) = if let Some(step) = approved.take() {
                (String::new(), step)
            } else {
                let begun = Instant::now();
                let (controls, text) = match closed {
                    Some(_) => (&[][..], "text \"This window is private. Open another app or ask the user.\"".into()),
                    None => (&screen.controls[..], screen.text()),
                };
                let done = if history.is_empty() {
                    "nothing".into()
                } else {
                    history.iter().enumerate().map(|(i, h)| format!("{}. {h}", i + 1)).collect::<Vec<_>>().join("\n")
                };
                let user = format!("Task: {task}\nDone so far:\n{done}\nWindow: {}\nControls:\n{text}", screen.title);
                let reply = self.reply(steps::SYSTEM, &user, &steps::grammar(controls, banned), stop)?;
                thought += begun.elapsed().as_millis() as u64;
                let chosen = steps::parse(&reply).ok_or("The model gave no clear step. Say the task in other words.")?;
                let control = chosen.1.target().and_then(|id| screen.control(id));
                let focus = if matches!(&chosen.1, Step::Key(k) if k == "enter") { desk.focused() } else { String::new() };
                let asked = control.cloned().or_else(|| {
                    (!focus.is_empty()).then(|| steps::Control { id: 0, kind: steps::Kind::Fill, role: "field", name: focus, value: String::new(), state: "" })
                });
                if steps::risky(&chosen.1, asked.as_ref(), &screen.app, task) {
                    let name = asked.as_ref().map_or("", |c| c.name.as_str());
                    let text = match &chosen.1 {
                        Step::Enter(_, text) => format!("Send “{text}” from “{name}”"),
                        Step::Key(_) => format!("Press Enter in “{name}”"),
                        Step::Web(words) => format!("Search the web for “{words}”"),
                        _ => format!("Press “{name}”"),
                    };
                    return Ok(json!({"state":"confirm","text":text,"window":screen.title,"history":history,
                        "approved":{"line":reply,"name":name,"role":asked.as_ref().map_or("", |c| c.role)}}));
                }
                chosen
            };
            let control = step.target().and_then(|id| screen.control(id)).cloned();
            let name = control.as_ref().map_or("", |c| c.name.as_str());
            // A search box or an address does nothing until Enter.
            if let Step::Type(id, text) = &step {
                let lower = name.to_lowercase();
                if ["search", "address", "find"].iter().any(|w| lower.contains(w)) {
                    step = Step::Enter(*id, text.clone());
                }
            }
            let said = step.say(name);
            let end = |state: &str| json!({"state":state,"text":said,"history":history,"lookMs":looked,"thinkMs":thought});
            match step {
                Step::Done(_) => return Ok(end("done")),
                Step::Ask(_) => return Ok(end("ask")),
                _ => {}
            }
            send("step", json!({"n":history.len()+1,"text":said,"why":why}));
            own.store(matches!(&step, Step::Key(k) if k == "esc"), Ordering::Release);
            let result = act(&desk, &screen, &step);
            stop.check()?;
            let begun = Instant::now();
            let next = settle(&desk, task, &screen, matches!(step, Step::Open(_) | Step::Web(_)) && result.is_ok(), stop)?;
            looked += begun.elapsed().as_millis() as u64;
            screen::escape();
            own.store(false, Ordering::Release);
            let same = next.window == screen.window && next.title == screen.title && next.text() == screen.text();
            banned = None;
            match &result {
                Err(problem) => history.push(format!("{said} (failed: {problem})")),
                Ok(()) if same => history.push(format!("{said} (nothing changed)")),
                Ok(()) => history.push(said.clone()),
            }
            if same {
                stuck += 1;
                banned = step.target();
                if stuck == 3 {
                    return Ok(json!({"state":"stuck","text":history.last(),"history":history}));
                }
            } else {
                stuck = 0;
                // The model sometimes presses a switch twice and undoes its own work.
                if let Some(c) = control.filter(|c| matches!(c.role, "switch" | "checkbox" | "option")) {
                    banned = next.controls.iter().find(|n| n.role == c.role && n.name == c.name).map(|n| n.id);
                }
            }
            screen = next;
        }
        Ok(json!({"state":"stuck","text":"This task needs more steps than I take at once.","history":history}))
    }

    // The user approved one step on a control. It must still be there under the same name.
    fn approved(&self, r: &Value, screen: &Screen) -> Result<Option<Step>, String> {
        let asked = &r["approved"];
        if asked.is_null() {
            return Ok(None);
        }
        let (_, step) = steps::parse(field(asked, "line")).ok_or("This approval has expired.")?;
        if steps::closed(&screen.app, &screen.title).is_some() {
            return Err("The window changed, so nothing was done.".into());
        }
        let Some(_) = step.target() else { return Ok(Some(step)) };
        let id = screen
            .controls
            .iter()
            .find(|c| c.role == field(asked, "role") && c.name == field(asked, "name"))
            .map(|c| c.id)
            .ok_or("The window changed, so nothing was done.")?;
        Ok(Some(match step {
            Step::Click(_) => Step::Click(id),
            Step::Type(_, text) => Step::Type(id, text),
            Step::Enter(_, text) => Step::Enter(id, text),
            other => other,
        }))
    }
}
