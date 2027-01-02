//! The window on top: its controls as short lines, and one action on one of them.
//! Everything goes through UI Automation. The mouse moves only for a control without it.
#![allow(non_upper_case_globals)]
use super::steps::{self, Control, Kind};
use std::{
    collections::HashMap,
    mem::size_of,
    thread::sleep,
    time::{Duration, Instant},
};
use windows::{
    core::{Interface, BOOL, BSTR, PWSTR},
    Win32::{
        Foundation::{CloseHandle, HWND, LPARAM, POINT, RECT, WPARAM},
        Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED},
        System::{
            Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED},
            Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION},
            Variant::VARIANT,
        },
        UI::{Accessibility::*, Input::KeyboardAndMouse::*, WindowsAndMessaging::*},
    },
};

pub type Res<T> = Result<T, String>;
const MOVED: &str = "You switched to another window, so I stopped.";
const MOST: usize = 80;
const BYTES: usize = 4600;

fn er(e: windows::core::Error) -> String {
    format!("Windows could not do that ({:08x}).", e.code().0 as u32)
}

pub struct Shown {
    pub window: HWND,
    pub title: String,
    pub app: String,
    class: String,
    pid: u32,
    popup: bool,
    topmost: bool,
}

pub struct Screen {
    pub window: HWND,
    pub title: String,
    pub app: String,
    pub controls: Vec<Control>,
    more: bool,
    elements: Vec<(IUIAutomationElement, RECT)>,
}

impl Screen {
    pub fn text(&self) -> String {
        if self.window.is_invalid() {
            return "text \"Nothing is open\"".into();
        }
        let mut lines: Vec<String> = self.controls.iter().map(Control::line).collect();
        if self.more {
            lines.push("text \"More below. Use scroll down to see it\"".into());
        }
        lines.join("\n")
    }
    pub fn control(&self, id: usize) -> Option<&Control> {
        self.controls.iter().find(|c| c.id == id && c.kind != Kind::Text)
    }
    fn element(&self, id: usize) -> Res<&(IUIAutomationElement, RECT)> {
        self.elements.get(id.wrapping_sub(1)).ok_or_else(|| "That control is gone.".into())
    }
}

fn windows() -> Vec<HWND> {
    unsafe extern "system" fn add(window: HWND, list: LPARAM) -> BOOL {
        let list = unsafe { &mut *(list.0 as *mut Vec<HWND>) };
        list.push(window);
        (list.len() < 2000).into()
    }
    let mut list: Vec<HWND> = Vec::new();
    let _ = unsafe { EnumWindows(Some(add), LPARAM(&raw mut list as isize)) };
    list
}

fn program(pid: u32) -> Option<String> {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut path = [0u16; 1024];
        let mut size = path.len() as u32;
        let found = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(path.as_mut_ptr()), &mut size);
        let _ = CloseHandle(process);
        found.ok()?;
        let path = String::from_utf16_lossy(&path[..size as usize]);
        Some(path.rsplit('\\').next()?.trim_end_matches(".exe").trim_end_matches(".EXE").to_owned())
    }
}

// A window a person could be working in, or a menu that belongs to one.
fn shown(window: HWND) -> Option<Shown> {
    unsafe {
        if !IsWindowVisible(window).as_bool() || IsIconic(window).as_bool() {
            return None;
        }
        let mut cloaked = 0u32;
        let _ = DwmGetWindowAttribute(window, DWMWA_CLOAKED, (&raw mut cloaked).cast(), 4);
        let mut area = RECT::default();
        GetWindowRect(window, &mut area).ok()?;
        let mut name = [0u16; 128];
        let size = GetClassNameW(window, &mut name) as usize;
        let class = String::from_utf16_lossy(&name[..size]);
        let popup = class == "#32768" || class.contains("WindowedPopup") || class == "Chrome_WidgetWin_2";
        let style = GetWindowLongW(window, GWL_EXSTYLE) as u32;
        let (wide, high) = (area.right - area.left, area.bottom - area.top);
        if cloaked != 0
            || matches!(class.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd")
            || !popup
                && (style & (WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0 | WS_EX_TRANSPARENT.0) != 0 || wide < 120 || high < 60)
        {
            return None;
        }
        let mut title = [0u16; 300];
        let size = GetWindowTextW(window, &mut title) as usize;
        let title = String::from_utf16_lossy(&title[..size]);
        if title.trim().is_empty() && !popup {
            return None;
        }
        let mut pid = 0;
        GetWindowThreadProcessId(window, Some(&mut pid));
        let app = program(pid)?;
        let ours = app.to_ascii_lowercase().starts_with("localpilot");
        (!ours).then(|| Shown { window, title: tidy(&title, 90), app, class, pid, popup, topmost: style & WS_EX_TOPMOST.0 != 0 })
    }
}

/// The window the user is working in, then the menus it has open.
pub fn top() -> Vec<Shown> {
    let mut list: Vec<Shown> = windows().into_iter().filter_map(shown).collect();
    let front = unsafe { GetForegroundWindow() };
    let Some(at) = list
        .iter()
        .position(|w| w.window == front && !w.popup)
        .or_else(|| list.iter().position(|w| !w.popup && !w.topmost))
        .or_else(|| list.iter().position(|w| !w.popup))
    else {
        return Vec::new();
    };
    let main = list.remove(at);
    list.truncate(at);
    list.retain(|w| w.popup && (w.pid == main.pid || w.class.contains("WindowedPopup")));
    list.truncate(2);
    list.insert(0, main);
    list
}

/// Every window that a person could work in, with its title.
pub fn open_windows() -> Vec<(HWND, String)> {
    windows().into_iter().filter_map(shown).filter(|w| !w.popup).map(|w| (w.window, w.title)).collect()
}

/// Windows keeps a program that starts later behind the window in use. This brings it forward.
/// An app that was already open counts only when `name` is given.
pub fn arrive(old: &[(HWND, String)], name: &str) -> bool {
    let list: Vec<Shown> = windows().into_iter().filter_map(shown).filter(|w| !w.popup && !w.topmost).collect();
    let fresh = list.iter().position(|w| !old.iter().any(|(window, _)| *window == w.window));
    let moved = || list.iter().position(|w| steps::browser(&w.app) && !old.iter().any(|(_, title)| *title == w.title));
    let known = || {
        let by = |names: Vec<&str>| steps::app(name, names.into_iter());
        by(list.iter().map(|w| w.title.rsplit(" - ").next().unwrap_or("")).collect()).or_else(|| by(list.iter().map(|w| w.app.as_str()).collect()))
    };
    fresh.or_else(moved).or_else(known).is_some_and(|i| front(list[i].window).is_ok())
}

fn tidy(text: &str, most: usize) -> String {
    let clean: String = text
        .chars()
        .map(|c| if c.is_control() || c.is_whitespace() { ' ' } else if c == '"' { '\'' } else { c })
        .filter(|c| !matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{2069}' | '\u{e000}'..='\u{f8ff}' | '\u{fffc}'))
        .collect();
    let clean = clean.split(' ').filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ");
    clean.chars().take(most).collect()
}

fn plain(text: windows::core::Result<BSTR>) -> String {
    text.map_or(String::new(), |t| String::from_utf16_lossy(&t))
}

fn pattern<T: Interface>(e: &IUIAutomationElement, id: UIA_PATTERN_ID) -> Option<T> {
    unsafe { e.GetCurrentPatternAs(id).ok() }
}

struct Found {
    control: Control,
    element: IUIAutomationElement,
    area: RECT,
}

pub struct Desk {
    ui: IUIAutomation,
    cache: IUIAutomationCacheRequest,
    seen: IUIAutomationCondition,
    hidden: IUIAutomationCondition,
}

impl Desk {
    pub fn open() -> Res<Self> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let ui: IUIAutomation = CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER).map_err(er)?;
            // An app that hangs must not hang the task.
            if let Ok(ui) = ui.cast::<IUIAutomation2>() {
                let _ = ui.SetConnectionTimeout(2000);
                let _ = ui.SetTransactionTimeout(3000);
            }
            let cache = ui.CreateCacheRequest().map_err(er)?;
            for id in [
                UIA_NamePropertyId,
                UIA_ControlTypePropertyId,
                UIA_ClassNamePropertyId,
                UIA_AutomationIdPropertyId,
                UIA_IsEnabledPropertyId,
                UIA_IsPasswordPropertyId,
                UIA_IsKeyboardFocusablePropertyId,
                UIA_BoundingRectanglePropertyId,
                UIA_IsInvokePatternAvailablePropertyId,
                UIA_IsTogglePatternAvailablePropertyId,
                UIA_ToggleToggleStatePropertyId,
                UIA_IsSelectionItemPatternAvailablePropertyId,
                UIA_SelectionItemIsSelectedPropertyId,
                UIA_IsValuePatternAvailablePropertyId,
                UIA_ValueValuePropertyId,
                UIA_ValueIsReadOnlyPropertyId,
                UIA_IsRangeValuePatternAvailablePropertyId,
                UIA_RangeValueValuePropertyId,
                UIA_ScrollVerticallyScrollablePropertyId,
                UIA_ScrollVerticalScrollPercentPropertyId,
            ] {
                cache.AddProperty(id).map_err(er)?;
            }
            let visible = ui.CreatePropertyCondition(UIA_IsOffscreenPropertyId, &VARIANT::from(false)).map_err(er)?;
            let seen = ui.CreateAndCondition(&visible, &ui.ControlViewCondition().map_err(er)?).map_err(er)?;
            let away = ui.CreatePropertyCondition(UIA_IsOffscreenPropertyId, &VARIANT::from(true)).map_err(er)?;
            let turns = ui.CreatePropertyCondition(UIA_IsTogglePatternAvailablePropertyId, &VARIANT::from(true)).map_err(er)?;
            let hidden = ui.CreateAndCondition(&away, &turns).map_err(er)?;
            Ok(Self { ui, cache, seen, hidden })
        }
    }

    /// Reads the top window. Controls that share a word with the task stay when there are too many.
    pub fn read(&self, task: &str) -> Res<Screen> {
        let windows = top();
        let Some(main) = windows.first() else {
            return Ok(Screen { window: HWND::default(), title: "Desktop".into(), app: String::new(), controls: vec![], more: false, elements: vec![] });
        };
        let (mut all, mut more) = (Vec::new(), false);
        // An open menu covers the window, so it comes first.
        for shown in windows[1..].iter().chain([main]) {
            more = self.collect(shown.window, &self.seen, &mut all)?;
        }
        // A switch that was scrolled past still works.
        if steps::toggles(task) && !all.iter().any(|f| steps::meant(&f.control.name, task)) {
            let mut away = Vec::new();
            self.collect(main.window, &self.hidden, &mut away)?;
            all.extend(away.into_iter().filter(|f| steps::meant(&f.control.name, task)));
        }
        let (title, app, window) = (main.title.clone(), main.app.clone(), main.window);
        all.retain(|f| !steps::frame(&f.control.name, task));
        let task: Vec<String> = task.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| w.chars().count() > 2).map(Into::into).collect();
        let (mut pressed, mut shown, mut bytes) = (0, 0, 0);
        let crowded = all.iter().filter(|f| f.control.kind != Kind::Text).count() > MOST;
        let mut copies = HashMap::new();
        let (mut controls, mut elements) = (Vec::new(), Vec::new());
        for Found { mut control, element, area } in all {
            let copy = copies.entry((control.role, control.name.clone())).or_insert(0);
            *copy += 1;
            let text = control.kind == Kind::Text;
            let name = control.name.to_lowercase();
            let wanted = control.kind == Kind::Fill || task.iter().any(|w| name.contains(w.as_str()));
            if text && (shown == 12 || *copy > 1) || !text && (*copy > 3 || crowded && !wanted && pressed >= MOST * 3 / 4 || pressed >= MOST) {
                continue;
            }
            if bytes > BYTES && !(wanted && bytes < BYTES * 5 / 4) {
                continue;
            }
            if text {
                shown += 1;
            } else {
                pressed += 1;
                control.id = pressed;
                elements.push((element, area));
            }
            bytes += control.name.len() + control.value.len() + 14;
            controls.push(control);
        }
        Ok(Screen { window, title, app, controls, more, elements })
    }

    // True when the largest list or page goes on below.
    fn collect(&self, window: HWND, which: &IUIAutomationCondition, all: &mut Vec<Found>) -> Res<bool> {
        let (mut largest, mut more) = (0, false);
        unsafe {
            let root = self.ui.ElementFromHandle(window).map_err(er)?;
            let list = root.FindAllBuildCache(TreeScope_Descendants, which, &self.cache).map_err(er)?;
            for i in 0..list.Length().unwrap_or(0).min(4000) {
                let Ok(e) = list.GetElement(i) else { continue };
                if e.GetCachedPropertyValue(UIA_ScrollVerticallyScrollablePropertyId).is_ok_and(|v| bool::try_from(&v).unwrap_or(false)) {
                    let size = e.CachedBoundingRectangle().map_or(0, |r| i64::from(r.right - r.left) * i64::from(r.bottom - r.top));
                    if size > largest {
                        let at = e.GetCachedPropertyValue(UIA_ScrollVerticalScrollPercentPropertyId).ok().and_then(|v| f64::try_from(&v).ok());
                        (largest, more) = (size, at.is_some_and(|at| at < 98.0));
                    }
                }
                all.extend(found(e));
            }
        }
        Ok(more)
    }

    pub fn press(&self, screen: &Screen, id: usize) -> Res<()> {
        let (e, area) = screen.element(id)?;
        let role = screen.control(id).map_or("", |c| c.role);
        let expand = || pattern::<IUIAutomationExpandCollapsePattern>(e, UIA_ExpandCollapsePatternId).map(|p| unsafe { p.Expand() });
        let select = || pattern::<IUIAutomationSelectionItemPattern>(e, UIA_SelectionItemPatternId).map(|p| unsafe { p.Select() });
        let toggle = || pattern::<IUIAutomationTogglePattern>(e, UIA_TogglePatternId).map(|p| unsafe { p.Toggle() });
        let invoke = || pattern::<IUIAutomationInvokePattern>(e, UIA_InvokePatternId).map(|p| unsafe { p.Invoke() });
        let done = match role {
            "tab" | "option" => select().or_else(invoke),
            "switch" | "checkbox" => toggle().or_else(invoke),
            "menu" | "list" => expand().or_else(invoke).or_else(select),
            "field" => Some(unsafe { e.SetFocus() }),
            _ => invoke().or_else(select).or_else(expand).or_else(toggle),
        };
        match done {
            Some(Ok(())) => Ok(()),
            // The app answers late when the press opened a dialog.
            Some(Err(e)) if e.code().0 as u32 == 0x8013_1505 => Ok(()),
            _ => tap(screen.window, e, area),
        }
    }

    pub fn fill(&self, screen: &Screen, id: usize, text: &str, enter: bool) -> Res<()> {
        let (e, area) = screen.element(id)?;
        let control = screen.control(id).ok_or("That control is gone.")?;
        if control.role == "slider" {
            let number = text.trim_end_matches('%').trim().parse::<f64>().map_err(|_| "A slider takes a number.")?;
            let range: IUIAutomationRangeValuePattern = pattern(e, UIA_RangeValuePatternId).ok_or("This slider cannot be set.")?;
            return unsafe { range.SetValue(number) }.map_err(er);
        }
        unsafe {
            let _ = e.SetFocus();
            if front(screen.window).is_err() {
                // Without the keyboard a plain field can still be set. Never overwrite a page of text.
                let value: IUIAutomationValuePattern = pattern(e, UIA_ValuePatternId).ok_or(MOVED)?;
                if !control.value.is_empty() || enter {
                    return Err(MOVED.into());
                }
                return value.SetValue(&BSTR::from(text)).map_err(er);
            }
            if !e.CurrentHasKeyboardFocus().is_ok_and(|f| f.as_bool()) {
                let _ = e.SetFocus();
                sleep(Duration::from_millis(40));
            }
            if area.bottom - area.top > 70 {
                chord(screen.window, "ctrl+end")?;
            } else if !control.value.is_empty() {
                chord(screen.window, "ctrl+a")?;
            }
        }
        write(screen.window, text)?;
        if enter {
            sleep(Duration::from_millis(60));
            chord(screen.window, "enter")?;
        }
        Ok(())
    }

    pub fn key(&self, screen: &Screen, keys: &str) -> Res<()> {
        front(screen.window)?;
        chord(screen.window, keys)
    }

    pub fn scroll(&self, screen: &Screen, down: bool) -> Res<()> {
        unsafe {
            let root = self.ui.ElementFromHandle(screen.window).map_err(er)?;
            let can = self.ui.CreatePropertyCondition(UIA_ScrollVerticallyScrollablePropertyId, &VARIANT::from(true)).map_err(er)?;
            let list = root.FindAll(TreeScope_Descendants, &can).map_err(er)?;
            let size = |e: &IUIAutomationElement| e.CurrentBoundingRectangle().map_or(0, |r| (r.right - r.left) as i64 * (r.bottom - r.top) as i64);
            let largest = (0..list.Length().unwrap_or(0)).filter_map(|i| list.GetElement(i).ok()).max_by_key(size);
            let amount = if down { ScrollAmount_LargeIncrement } else { ScrollAmount_LargeDecrement };
            match largest.and_then(|e| pattern::<IUIAutomationScrollPattern>(&e, UIA_ScrollPatternId)) {
                Some(p) => p.Scroll(ScrollAmount_NoAmount, amount).map_err(er),
                None => self.key(screen, if down { "pagedown" } else { "pageup" }),
            }
        }
    }

    /// The name of the control that has the keyboard.
    pub fn focused(&self) -> String {
        tidy(&plain(unsafe { self.ui.GetFocusedElement().and_then(|e| e.CurrentName()) }), 70)
    }
}

fn found(element: IUIAutomationElement) -> Option<Found> {
    let e = &element;
    unsafe {
        let flag = |id| e.GetCachedPropertyValue(id).ok().and_then(|v| bool::try_from(&v).ok()).unwrap_or(false);
        let string = |id| plain(e.GetCachedPropertyValue(id).and_then(|v| BSTR::try_from(&v)));
        if !e.CachedIsEnabled().ok()?.as_bool() || e.CachedIsPassword().ok()?.as_bool() {
            return None;
        }
        let area = e.CachedBoundingRectangle().ok()?;
        let kind = e.CachedControlType().ok()?;
        let (invoke, toggle) = (flag(UIA_IsInvokePatternAvailablePropertyId), flag(UIA_IsTogglePatternAvailablePropertyId));
        // A switch out of view has no size.
        if !toggle && (area.right - area.left < 4 || area.bottom - area.top < 4) {
            return None;
        }
        let (value, read_only) = (flag(UIA_IsValuePatternAvailablePropertyId), flag(UIA_ValueIsReadOnlyPropertyId));
        let (role, kind) = match kind {
            UIA_EditControlTypeId if !read_only => ("field", Kind::Fill),
            UIA_DocumentControlTypeId if !(value && read_only) && flag(UIA_IsKeyboardFocusablePropertyId) => ("field", Kind::Fill),
            UIA_ComboBoxControlTypeId if value && !read_only => ("field", Kind::Fill),
            UIA_ComboBoxControlTypeId => ("list", Kind::Press),
            UIA_SliderControlTypeId | UIA_SpinnerControlTypeId if flag(UIA_IsRangeValuePatternAvailablePropertyId) => ("slider", Kind::Fill),
            UIA_ButtonControlTypeId if toggle => ("switch", Kind::Press),
            UIA_ButtonControlTypeId | UIA_SplitButtonControlTypeId => ("button", Kind::Press),
            UIA_CheckBoxControlTypeId => ("checkbox", Kind::Press),
            UIA_RadioButtonControlTypeId => ("option", Kind::Press),
            UIA_HyperlinkControlTypeId => ("link", Kind::Press),
            UIA_TabItemControlTypeId => ("tab", Kind::Press),
            UIA_MenuItemControlTypeId => ("menu", Kind::Press),
            UIA_ListItemControlTypeId | UIA_TreeItemControlTypeId | UIA_DataItemControlTypeId => ("item", Kind::Press),
            UIA_TitleBarControlTypeId | UIA_ScrollBarControlTypeId | UIA_ThumbControlTypeId | UIA_WindowControlTypeId => return None,
            _ if invoke => ("button", Kind::Press),
            UIA_TextControlTypeId | UIA_StatusBarControlTypeId => ("text", Kind::Text),
            _ => return None,
        };
        let name = tidy(&plain(e.CachedName()), 70);
        let id = plain(e.CachedAutomationId());
        if name.is_empty() && kind != Kind::Fill
            || name.to_lowercase().contains("terminal") && kind == Kind::Fill
            || kind == Kind::Text && name.chars().count() < 2
            || name.starts_with("Vertical ") && name.ends_with("crease")
            || name.starts_with("Horizontal ") && name.ends_with("crease")
            || ["Small", "Large", "Page", "Up", "Down", "Line"].iter().any(|p| id.starts_with(p))
                && ["Increment", "Decrement", "Button", "PageButton"].iter().any(|p| id.ends_with(p))
        {
            return None;
        }
        let shown = match (role, kind) {
            ("slider", _) => e.GetCachedPropertyValue(UIA_RangeValueValuePropertyId).ok().and_then(|v| f64::try_from(&v).ok()).map_or(String::new(), |n| n.round().to_string()),
            _ if kind == Kind::Fill || role == "list" => {
                let text = string(UIA_ValueValuePropertyId);
                if text.is_empty() && !value {
                    let text: Option<IUIAutomationTextPattern> = pattern(e, UIA_TextPatternId);
                    text.map_or(String::new(), |t| plain(t.DocumentRange().and_then(|d| d.GetText(80))))
                } else {
                    text
                }
            }
            _ => String::new(),
        };
        let state = match role {
            "switch" | "checkbox" => match e.GetCachedPropertyValue(UIA_ToggleToggleStatePropertyId).ok().and_then(|v| i32::try_from(&v).ok()) {
                Some(1) => "on",
                Some(0) => "off",
                _ => "",
            },
            "item" | "tab" | "option" if flag(UIA_SelectionItemIsSelectedPropertyId) => "selected",
            _ => "",
        };
        let name = if name.is_empty() { "Text".into() } else { name };
        let control = Control { id: 0, kind, role, name, value: tidy(&shown, 60), state };
        Some(Found { control, element, area })
    }
}

fn owner(window: HWND) -> HWND {
    unsafe { GetAncestor(window, GA_ROOTOWNER) }
}
fn in_front(window: HWND) -> bool {
    let front = unsafe { GetForegroundWindow() };
    front == window || !front.is_invalid() && owner(front) == owner(window)
}

/// Brings the window forward so that keys reach it and nothing else.
fn front(window: HWND) -> Res<()> {
    for turn in 0..3 {
        if turn == 1 {
            // Windows lets the process that sent the last input change the front window.
            send(&[press(VK_MENU, false), press(VK_MENU, true)]);
        }
        if !in_front(window) {
            let _ = unsafe { SetForegroundWindow(window) };
        }
        let until = Instant::now() + Duration::from_millis(250);
        while Instant::now() < until {
            if in_front(window) {
                return Ok(());
            }
            sleep(Duration::from_millis(10));
        }
    }
    Err("Windows did not let me bring that window to the front.".into())
}

fn send(list: &[INPUT]) -> bool {
    unsafe { SendInput(list, size_of::<INPUT>() as i32) as usize == list.len() }
}
fn stroke(key: VIRTUAL_KEY, scan: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: key, wScan: scan, dwFlags: flags, ..Default::default() } } }
}
fn press(key: VIRTUAL_KEY, up: bool) -> INPUT {
    let wide = matches!(key, VK_UP | VK_DOWN | VK_LEFT | VK_RIGHT | VK_HOME | VK_END | VK_PRIOR | VK_NEXT);
    let mut flags = KEYBD_EVENT_FLAGS(0);
    if wide {
        flags |= KEYEVENTF_EXTENDEDKEY;
    }
    if up {
        flags |= KEYEVENTF_KEYUP;
    }
    stroke(key, 0, flags)
}

/// Keys for Windows itself, whatever window is in front.
pub fn combo(list: &[VIRTUAL_KEY]) -> Res<()> {
    let strokes: Vec<INPUT> = list.iter().map(|k| press(*k, false)).chain(list.iter().rev().map(|k| press(*k, true))).collect();
    if send(&strokes) {
        Ok(())
    } else {
        Err("Windows did not accept the keys.".into())
    }
}

fn chord(window: HWND, keys: &str) -> Res<()> {
    let list: Vec<VIRTUAL_KEY> = keys
        .split('+')
        .map(|k| match k {
            "ctrl" => VK_CONTROL,
            "alt" => VK_MENU,
            "enter" => VK_RETURN,
            "esc" => VK_ESCAPE,
            "tab" => VK_TAB,
            "space" => VK_SPACE,
            "up" => VK_UP,
            "down" => VK_DOWN,
            "left" => VK_LEFT,
            "right" => VK_RIGHT,
            "home" => VK_HOME,
            "end" => VK_END,
            "pageup" => VK_PRIOR,
            "pagedown" => VK_NEXT,
            "backspace" => VK_BACK,
            "f5" => VK_F5,
            "f11" => VK_F11,
            letter => VIRTUAL_KEY(letter.bytes().next().unwrap_or(b' ').to_ascii_uppercase().into()),
        })
        .collect();
    if !in_front(window) {
        return Err(MOVED.into());
    }
    combo(&list)
}

fn write(window: HWND, text: &str) -> Res<()> {
    let units: Vec<u16> = text.encode_utf16().collect();
    for part in units.chunks(32) {
        if !in_front(window) {
            return Err(MOVED.into());
        }
        let strokes: Vec<INPUT> = part
            .iter()
            .flat_map(|u| [stroke(VIRTUAL_KEY(0), *u, KEYEVENTF_UNICODE), stroke(VIRTUAL_KEY(0), *u, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP)])
            .collect();
        if !send(&strokes) {
            return Err("Windows did not accept the text.".into());
        }
        sleep(Duration::from_millis(12));
    }
    Ok(())
}

// A real click, then the pointer goes back.
fn tap(window: HWND, e: &IUIAutomationElement, area: &RECT) -> Res<()> {
    if area.right - area.left < 4 {
        return Err("That control is not in view.".into());
    }
    front(window)?;
    unsafe {
        let mut at = POINT::default();
        if !e.GetClickablePoint(&mut at).is_ok_and(|ok| ok.as_bool()) {
            at = POINT { x: (area.left + area.right) / 2, y: (area.top + area.bottom) / 2 };
        }
        let under = WindowFromPoint(at);
        if owner(under) != owner(window) {
            return Err("Another window covers that control.".into());
        }
        let mut old = POINT::default();
        let _ = GetCursorPos(&mut old);
        SetCursorPos(at.x, at.y).map_err(er)?;
        let button = |flags| INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dwFlags: flags, ..Default::default() } } };
        let ok = send(&[button(MOUSEEVENTF_LEFTDOWN), button(MOUSEEVENTF_LEFTUP)]);
        sleep(Duration::from_millis(30));
        let _ = SetCursorPos(old.x, old.y);
        ok.then_some(()).ok_or_else(|| "Windows did not accept the click.".into())
    }
}

/// Asks every window of an app to close. The app itself offers to save.
pub fn close(name: &str) -> Res<String> {
    let list: Vec<Shown> = windows().into_iter().filter_map(shown).filter(|w| !w.popup).collect();
    let titles: Vec<String> = list.iter().map(|w| w.title.rsplit(" - ").next().unwrap_or("").to_owned()).collect();
    let found = steps::app(name, titles.iter().map(String::as_str)).or_else(|| steps::app(name, list.iter().map(|w| w.app.as_str())));
    let found = found.ok_or("That app is not open.")?;
    for window in list.iter().filter(|w| w.pid == list[found].pid) {
        unsafe { PostMessageW(Some(window.window), WM_CLOSE, WPARAM(0), LPARAM(0)) }.map_err(er)?;
    }
    Ok(titles[found].clone())
}

/// True while the user holds Esc.
pub fn escape() -> bool {
    unsafe { GetAsyncKeyState(VK_ESCAPE.0.into()) as u16 & 0x8001 != 0 }
}
