//! Common device commands. Windows does them in a few milliseconds and no model is asked.
use super::screen::{combo, Res};
use windows::{
    core::{w, PCWSTR},
    Devices::Radios::{Radio, RadioAccessStatus, RadioKind, RadioState},
    Win32::{
        Foundation::{CloseHandle, LPARAM, WPARAM},
        Media::Audio::{eConsole, eRender, Endpoints::IAudioEndpointVolume, IMMDeviceEnumerator, MMDeviceEnumerator},
        Storage::FileSystem::{CreateFileW, FILE_ATTRIBUTE_NORMAL, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING},
        System::{
            Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED},
            Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_DWORD},
            IO::DeviceIoControl,
        },
        UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::{SendMessageTimeoutW, HWND_BROADCAST, SMTO_ABORTIFHUNG, WM_SETTINGCHANGE}},
    },
};

const STEP: i32 = 10;

/// `what` is a device, `how` is on, off, up, down or a number.
pub fn run(what: &str, how: &str) -> Res<String> {
    let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
    let goal = |now: i32| match how {
        "up" => Ok((now + STEP).min(100)),
        "down" => Ok((now - STEP).max(0)),
        number => number.parse().map(|n: i32| n.clamp(0, 100)).map_err(|_| "Use a number from 0 to 100.".to_owned()),
    };
    match what {
        "volume" => volume(goal),
        "mute" => mute(how != "off"),
        "brightness" => brightness(goal),
        "dark" => dark(how != "off"),
        "wifi" => radio(RadioKind::WiFi, "Wi-Fi", how != "off"),
        "bluetooth" => radio(RadioKind::Bluetooth, "Bluetooth", how != "off"),
        "media" => {
            let (key, said) = match how {
                "next" => (VK_MEDIA_NEXT_TRACK, "Next track."),
                "previous" => (VK_MEDIA_PREV_TRACK, "Previous track."),
                _ => (VK_MEDIA_PLAY_PAUSE, "Play or pause sent."),
            };
            combo(&[key]).map(|()| said.into())
        }
        "desktop" => combo(&[VK_LWIN, VK_D]).map(|()| "The desktop is shown.".into()),
        "screenshot" => combo(&[VK_LWIN, VK_SNAPSHOT]).map(|()| "The screenshot is in Pictures, Screenshots.".into()),
        _ => Err("Choose an available local action.".into()),
    }
}

fn speaker() -> Res<IAudioEndpointVolume> {
    unsafe {
        let list: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(none)?;
        list.GetDefaultAudioEndpoint(eRender, eConsole).and_then(|d| d.Activate(CLSCTX_ALL, None)).map_err(none)
    }
}
fn none(_: windows::core::Error) -> String {
    "No speaker was found.".into()
}

fn volume(goal: impl Fn(i32) -> Res<i32>) -> Res<String> {
    let speaker = speaker()?;
    unsafe {
        let now = (speaker.GetMasterVolumeLevelScalar().map_err(none)? * 100.0).round() as i32;
        let next = goal(now)?;
        speaker.SetMasterVolumeLevelScalar(next as f32 / 100.0, std::ptr::null()).map_err(none)?;
        if next > now {
            let _ = speaker.SetMute(false, std::ptr::null());
        }
        Ok(format!("Volume is {next}%."))
    }
}
fn mute(on: bool) -> Res<String> {
    unsafe { speaker()?.SetMute(on, std::ptr::null()) }.map_err(none)?;
    Ok(if on { "Sound is off." } else { "Sound is on." }.into())
}

// The panel of a laptop. An external monitor has its own buttons.
fn brightness(goal: impl Fn(i32) -> Res<i32>) -> Res<String> {
    const QUERY: u32 = 0x0023_0498;
    const SET: u32 = 0x0023_049c;
    let failed = |_| "This screen does not let Windows change its brightness.".to_owned();
    unsafe {
        let panel = CreateFileW(w!(r"\\.\LCD"), 0xc000_0000, FILE_SHARE_READ | FILE_SHARE_WRITE, None, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, None).map_err(failed)?;
        let mut state = [0u8; 3];
        let mut size = 0;
        let result = DeviceIoControl(panel, QUERY, None, 0, Some(state.as_mut_ptr().cast()), 3, Some(&mut size), None).map_err(failed).and_then(|()| {
            let next = goal(state[1].max(state[2]).into())?;
            let set = [3u8, next as u8, next as u8];
            DeviceIoControl(panel, SET, Some(set.as_ptr().cast()), 3, None, 0, Some(&mut size), None).map_err(failed)?;
            Ok(format!("Brightness is {next}%."))
        });
        let _ = CloseHandle(panel);
        result
    }
}

fn dark(on: bool) -> Res<String> {
    let light = u32::from(!on);
    let key = w!(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
    for name in [w!("AppsUseLightTheme"), w!("SystemUsesLightTheme")] {
        unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, key, name, REG_DWORD.0, Some((&raw const light).cast()), 4) }
            .ok()
            .map_err(|_| "Windows did not save the theme.".to_owned())?;
    }
    let area: PCWSTR = w!("ImmersiveColorSet");
    unsafe { SendMessageTimeoutW(HWND_BROADCAST, WM_SETTINGCHANGE, WPARAM(0), LPARAM(area.0 as isize), SMTO_ABORTIFHUNG, 200, None) };
    Ok(if on { "Dark mode is on." } else { "Light mode is on." }.into())
}

fn radio(kind: RadioKind, name: &str, on: bool) -> Res<String> {
    let missing = |_| format!("{name} is not available on this PC.");
    if Radio::RequestAccessAsync().and_then(|a| a.join()).map_err(missing)? != RadioAccessStatus::Allowed {
        return Err(format!("Windows does not let apps change {name}."));
    }
    let list = Radio::GetRadiosAsync().and_then(|a| a.join()).map_err(missing)?;
    let radio = list.into_iter().find(|r| r.Kind().is_ok_and(|k| k == kind)).ok_or_else(|| format!("{name} is not available on this PC."))?;
    let state = if on { RadioState::On } else { RadioState::Off };
    radio.SetStateAsync(state).and_then(|a| a.join()).map_err(missing)?;
    Ok(format!("{name} is {}.", if on { "on" } else { "off" }))
}
