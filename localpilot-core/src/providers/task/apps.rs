//! Every app in the Start menu, and how to start one.
use super::screen::Res;
use std::{os::windows::process::CommandExt, process::Command};
use windows::{
    core::{w, PWSTR},
    Win32::{
        System::Com::CoTaskMemFree,
        UI::Shell::{
            AssocQueryStringW, BHID_EnumItems, FOLDERID_AppsFolder, IEnumShellItems, IShellItem, SHGetKnownFolderItem,
            ASSOCF_IS_PROTOCOL, ASSOCSTR_EXECUTABLE, KF_FLAG_DEFAULT, SIGDN, SIGDN_NORMALDISPLAY, SIGDN_PARENTRELATIVEPARSING,
        },
    },
};

// The app outlives LocalPilot.
const OWN: u32 = 0x0100_0000 | 0x0800_0000;

pub struct App {
    pub name: String,
    id: String,
}

fn text(item: &IShellItem, kind: SIGDN) -> Option<String> {
    unsafe {
        let text = item.GetDisplayName(kind).ok()?;
        let out = text.to_string().ok();
        CoTaskMemFree(Some(text.0.cast()));
        out
    }
}

pub fn list() -> Vec<App> {
    let read = || unsafe {
        let folder: IShellItem = SHGetKnownFolderItem(&FOLDERID_AppsFolder, KF_FLAG_DEFAULT, None).ok()?;
        let items: IEnumShellItems = folder.BindToHandler(None, &BHID_EnumItems).ok()?;
        let mut out = Vec::new();
        loop {
            let mut next = [None];
            let _ = items.Next(&mut next, None);
            let Some(item) = next[0].take() else { break };
            let (Some(name), Some(id)) = (text(&item, SIGDN_NORMALDISPLAY), text(&item, SIGDN_PARENTRELATIVEPARSING)) else {
                continue;
            };
            let lower = name.to_lowercase();
            // Web links, manuals and uninstallers also sit in the Start menu.
            if !id.contains("://") && !["uninstall", "readme", "release notes", "documentation", "website"].iter().any(|w| lower.contains(w)) {
                out.push(App { name, id });
            }
        }
        Some(out)
    };
    read().unwrap_or_default()
}

pub fn open(app: &App) -> Res<()> {
    let id = app.id.replace('"', "");
    start(Command::new("explorer.exe").raw_arg(format!("\"shell:AppsFolder\\{id}\"")))
}

pub fn search(address: &str, words: &str) -> Res<()> {
    let query: String = words.bytes().map(|b| if b.is_ascii_alphanumeric() { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    browse(&format!("{address}{query}"))
}

pub fn browse(address: &str) -> Res<()> {
    let link = format!("https://{address}");
    let mut path = [0u16; 600];
    let mut size = path.len() as u32;
    let found = unsafe { AssocQueryStringW(ASSOCF_IS_PROTOCOL, ASSOCSTR_EXECUTABLE, w!("https"), w!("open"), Some(PWSTR(path.as_mut_ptr())), &mut size) };
    let path = String::from_utf16_lossy(&path[..(size as usize).saturating_sub(1).min(600)]);
    let handler = |link: &str| start(Command::new("rundll32.exe").args(["url.dll,FileProtocolHandler", link]));
    match path.rsplit('\\').next().unwrap_or("").to_lowercase().as_str() {
        // No browser was ever chosen here. Edge is part of Windows.
        "openwith.exe" => handler(&format!("microsoft-edge:{link}")),
        // A browser from the Store has no program of its own.
        name if found.is_err() || !name.ends_with(".exe") || name == "launchwinapp.exe" => handler(&link),
        _ => start(Command::new(&path).arg(&link)),
    }
}

pub fn settings(page: &str) -> Res<()> {
    start(Command::new("explorer.exe").arg(format!("ms-settings:{page}")))
}

fn start(command: &mut Command) -> Res<()> {
    command.creation_flags(OWN).spawn().map(drop).map_err(|_| "Windows could not start that.".into())
}
