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
mod quick;
mod screen;
mod steps;
use screen::{Desk, Screen};
use steps::Step;
use windows::Win32::Foundation::HWND;

const TURNS: usize = 24;
pub const PROMPTS: [&str; 3] = [steps::PLAN, steps::PLACE, steps::SYSTEM];

/// The controls of the top window, as the model sees them.
pub fn look() -> Result<Value, String> {
    let start = Instant::now();
    let screen = Desk::open()?.read("")?;
    Ok(json!({"app":screen.app,"title":screen.title,"text":screen.text(),"ms":start.elapsed().as_millis() as u64}))
}

/// Sound, light, radios and media keys.
pub fn quick(what: &str, how: &str) -> Result<Value, String> {
    quick::run(what, how).map(|text| json!({"text":text}))
}

/// Finds an installed app by its spoken name. Opens it once the user has agreed.
pub fn open(name: &str, approved: bool) -> Result<Value, String> {
    Desk::open()?;
    start(name, approved).map(|name| json!({"name":name}))
}

// An installed app, or else a website with that name.
fn start(name: &str, approved: bool) -> Result<String, String> {
    let list = apps::list();
    if let Some(app) = steps::app(name, list.iter().map(|a| a.name.as_str())).map(|i| &list[i]) {
        if let Some(why) = steps::closed(&app.name, "").filter(|_| approved) {
            return Err(why.into());
        }
        return if approved { apps::open(app) } else { Ok(()) }.map(|()| app.name.clone());
    }
    let (_, address) = steps::site(name).ok_or("No installed app has that name.")?;
    if approved { apps::browse(address) } else { Ok(()) }.map(|()| name.to_owned())
}

fn act(desk: &Desk, screen: &Screen, step: &Step) -> Result<(), String> {
    match step {
        Step::Open(name) => match steps::closed(name, "") {
            Some(why) => Err(why.into()),
            None => start(name, true).map(drop),
        },
        Step::Web(words) => apps::search("www.google.com/search?q=", words),
        Step::Video(words) => apps::search("www.youtube.com/results?search_query=", words),
        Step::Settings(page) => apps::settings(steps::page(page).ok_or("Settings has no such page.")?),
        Step::Click(id) => desk.press(screen, *id),
        Step::Type(id, text) => desk.fill(screen, *id, text, false),
        Step::Enter(id, text) => desk.fill(screen, *id, text, true),
        Step::Key(key) => desk.key(screen, key),
        Step::Scroll(down) => desk.scroll(screen, *down),
        Step::Done(_) | Step::Ask(_) => Ok(()),
    }
}

// Waits until the window has changed and stands still. An app needs longer to start.
// It may also start behind the window in use. Then it is brought forward.
fn settle(desk: &Desk, task: &str, before: &Screen, started: Option<(&str, &[(HWND, String)])>, link: bool, stop: &Stop) -> Result<Screen, String> {
    let begun = Instant::now();
    let starting = started.is_some();
    let most = Duration::from_millis(if starting { 15000 } else if link { 2500 } else { 900 });
    let old = before.text();
    thread::sleep(Duration::from_millis(90));
    let mut last = desk.read(task)?;
    // A page shows its frame first and fills in later.
    let calm = Duration::from_millis(match started {
        Some(("", _)) => 1200,
        Some(_) => 600,
        None if link => 900,
        None => 220,
    });
    let mut since = Instant::now();
    loop {
        stop.check()?;
        // The app may already be in front. Its own window then shows the change.
        let changed = last.window != before.window
            || (!starting || begun.elapsed() > Duration::from_millis(700)) && (last.title != before.title || last.text() != old);
        if begun.elapsed() > if changed { most + Duration::from_millis(1500) } else { most } {
            return Ok(last);
        }
        if let Some((name, open)) = started.filter(|_| !changed && begun.elapsed() > Duration::from_millis(700)) {
            // A second window of the same app gets time to show up first.
            screen::arrive(open, if begun.elapsed() > Duration::from_secs(4) { name } else { "" });
        }
        thread::sleep(Duration::from_millis(if changed { 110 } else { 160 }));
        let next = desk.read(task)?;
        if next.window != last.window || next.text() != last.text() {
            since = Instant::now();
        }
        last = next;
        if changed && since.elapsed() > calm && !last.controls.is_empty() {
            return Ok(last);
        }
    }
}

impl Providers {
    fn reply(&self, system: &str, user: &str, grammar: &str, stop: &Stop) -> Result<String, String> {
        // Checked again for every step. A hot or busy GPU hands over to the processor.
        let session = self.session(&json!({"runtime":"builtin"}), stop)?;
        let body = json!({"model":session.model,"messages":[{"role":"system","content":system},{"role":"user","content":user}],
            "grammar":grammar,"temperature":0,"max_tokens":220,"seed":1103,"stream":false,"cache_prompt":true,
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
        let (system, user, grammar) = steps::plan(text, &hints);
        let reply = self.reply(system, &user, grammar, stop)?;
        Ok(json!({"task":steps::planned(&reply, text)}))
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

    // The next step for what is on screen. The model is asked only when the controls leave a choice.
    fn choose(&self, task: &str, screen: &Screen, history: &[String], banned: &[usize], stop: &Stop) -> Result<(String, Step), String> {
        let private = steps::closed(&screen.app, &screen.title).is_some();
        if let Some(step) = steps::obvious(task, history, &screen.title, &screen.controls).filter(|_| !private) {
            return Ok((String::new(), step));
        }
        let (controls, text) = if private {
            (&[][..], "text \"This window is private. Open another app or ask the user.\"".into())
        } else {
            (&screen.controls[..], screen.text())
        };
        let done: String = history.iter().enumerate().map(|(i, h)| format!("{}. {h}\n", i + 1)).collect();
        let done = if done.is_empty() { "nothing\n" } else { &done };
        let user = format!("Task: {task}\nDone so far:\n{done}Window: {}\nControls:\n{text}", screen.title);
        let reply = self.reply(steps::SYSTEM, &user, &steps::grammar(controls, banned), stop)?;
        let (why, step) = steps::parse(&reply).ok_or("The model gave no clear step. Say the task in other words.")?;
        if matches!(step, Step::Done(_)) && !steps::proven(task, history) {
            return Err("I found no switch with that name.".into());
        }
        Ok((why, step))
    }

    fn steps(&self, r: &Value, stop: &Stop, send: &impl Fn(&str, Value), own: &AtomicBool) -> Result<Value, String> {
        let task = field(r, "value").trim();
        if task.is_empty() || task.len() > 1200 || !safe(task) {
            return Err("Use a shorter task.".into());
        }
        let mut history: Vec<String> = r["history"].as_array().into_iter().flatten().filter_map(|h| h.as_str().map(Into::into)).collect();
        let desk = Desk::open()?;
        let mut screen = desk.read(task)?;
        let mut approved = self.approved(r, &screen)?;
        let mut first = None;
        let (mut looked, mut thought) = (0, 0);
        if history.is_empty() && approved.is_none() {
            if let Some(name) = steps::closing(task) {
                let name = screen::close(&name)?;
                return Ok(json!({"state":"done","text":format!("Asked {name} to close."),"history":[format!("close {name}")]}));
            }
            first = steps::start(task);
            if first.is_none() {
                let begun = Instant::now();
                let (system, user, grammar) = steps::place(task, &screen.title);
                let reply = self.reply(system, &user, &grammar, stop)?;
                thought += begun.elapsed().as_millis() as u64;
                first = steps::placed(&reply, task, &screen.app, &screen.title);
            }
        }
        // What was pressed on which screen. The same screen again means it did not help.
        let mut tried: Vec<(String, usize)> = Vec::new();
        let (mut undo, mut stuck) = (None, 0);
        for _ in 0..TURNS {
            stop.check()?;
            let agreed = approved.take();
            let begun = Instant::now();
            let (why, mut step) = match agreed.clone().or_else(|| first.take()) {
                Some(step) => (String::new(), step),
                None => {
                    let seen = screen.text();
                    let banned: Vec<usize> = tried.iter().filter(|(text, _)| *text == seen).map(|(_, id)| *id).chain(undo).collect();
                    self.choose(task, &screen, &history, &banned, stop)?
                }
            };
            thought += begun.elapsed().as_millis() as u64;
            let control = step.target().and_then(|id| screen.control(id)).cloned();
            let name = control.as_ref().map_or("", |c| c.name.as_str());
            // A search box or an address does nothing until Enter.
            if let Step::Type(id, text) = &step {
                let lower = name.to_lowercase();
                if ["search", "address", "find"].iter().any(|w| lower.contains(w)) {
                    step = Step::Enter(*id, text.clone());
                }
            }
            if agreed.is_none() {
                // Enter goes to the field that has the keyboard.
                let field = match &step {
                    Step::Key(key) if key == "enter" => desk.focused(),
                    _ => name.to_owned(),
                };
                let role = control.as_ref().map_or("field", |c| c.role);
                if steps::risky(&step, role, &field, &screen.app, task) {
                    return Ok(json!({"state":"confirm","text":step.ask(&field),"window":screen.title,"history":history,
                        "approved":{"line":step.line(),"name":name,"role":role}}));
                }
            }
            let said = step.say(name);
            let end = |state: &str| json!({"state":state,"text":said,"history":history,"lookMs":looked,"thinkMs":thought});
            match step {
                Step::Done(_) => return Ok(end("done")),
                Step::Ask(_) => return Ok(end("ask")),
                _ => send("step", json!({"n":history.len()+1,"text":said,"why":why})),
            }
            own.store(matches!(&step, Step::Key(key) if key == "esc"), Ordering::Release);
            let open = screen::open_windows();
            let result = act(&desk, &screen, &step);
            stop.check()?;
            let begun = Instant::now();
            let started = match &step {
                Step::Open(name) => Some(name.as_str()),
                Step::Settings(_) => Some("Settings"),
                Step::Web(_) | Step::Video(_) => Some(""),
                _ => None,
            };
            let next = settle(&desk, task, &screen, started.filter(|_| result.is_ok()).map(|name| (name, &open[..])), control.as_ref().is_some_and(|c| c.role == "link"), stop)?;
            looked += begun.elapsed().as_millis() as u64;
            screen::escape();
            own.store(false, Ordering::Release);
            let same = next.window == screen.window && next.title == screen.title && next.text() == screen.text();
            history.push(match result {
                Err(problem) => format!("{said} (failed: {problem})"),
                Ok(()) if same => format!("{said} (nothing changed)"),
                Ok(()) => said,
            });
            if same && matches!(step, Step::Web(_) | Step::Video(_)) {
                return Ok(json!({"state":"stuck","text":"The browser did not open.","history":history}));
            }
            stuck = if same { stuck + 1 } else { 0 };
            if stuck == 3 {
                return Ok(json!({"state":"stuck","text":history.last(),"history":history}));
            }
            tried.extend(step.target().map(|id| (screen.text(), id)));
            // The model sometimes presses a switch twice and undoes its own work.
            undo = control
                .filter(|c| matches!(c.role, "switch" | "checkbox" | "option"))
                .and_then(|c| next.controls.iter().find(|n| n.role == c.role && n.name == c.name).map(|n| n.id));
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
        let step = steps::step(field(asked, "line")).ok_or("This approval has expired.")?;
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
