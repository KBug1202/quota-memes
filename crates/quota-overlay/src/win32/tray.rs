use quota_core::i18n::item_name;
use quota_core::models::{CurrencyCode, DailySummaryPayload, LanguageCode};
use quota_core::pricing_math::{format_compact_tokens, format_money};
use windows::core::{PCWSTR, w};
use windows::Win32::Foundation::{ERROR_SUCCESS, HINSTANCE, HWND, POINT};
use windows::Win32::System::Registry::{
    RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW,
    HKEY, HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, REG_SZ,
};
use windows::Win32::UI::Shell::{
    Shell_NotifyIconW, NIF_ICON, NIF_INFO, NIF_MESSAGE, NIF_TIP, NIIF_INFO, NIM_ADD, NIM_DELETE,
    NIM_MODIFY, NOTIFYICONDATAW,
};
use windows::Win32::UI::WindowsAndMessaging::{
    AppendMenuW, CreatePopupMenu, DestroyMenu, GetCursorPos, LoadIconW, SetForegroundWindow,
    TrackPopupMenu, IDI_APPLICATION, MF_CHECKED, MF_SEPARATOR, MF_STRING, MF_UNCHECKED,
    TPM_BOTTOMALIGN, TPM_LEFTALIGN, TPM_RIGHTBUTTON, WM_APP,
};

pub const WM_TRAY_ICON: u32 = WM_APP + 1;
pub const TRAY_ICON_ID: u32 = 1001;

pub const CMD_TRAY_OPEN_STUDIO: usize = 2001;
pub const CMD_TRAY_TEST_RAIN: usize = 2002;
pub const CMD_TRAY_SYNC_PRICES: usize = 2003;
pub const CMD_TRAY_TOGGLE_MUTE: usize = 2004;
pub const CMD_TRAY_TOGGLE_STARTUP: usize = 2005;
pub const CMD_TRAY_QUIT: usize = 2006;

const RUN_REG_SUBKEY: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
const RUN_VALUE_NAME: PCWSTR = w!("QuotaMemes");

pub fn to_wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

pub fn add_tray_icon(hwnd: HWND, hinstance: HINSTANCE) {
    unsafe {
        let icon = LoadIconW(Some(hinstance), PCWSTR(1 as *const u16))
            .or_else(|_| LoadIconW(None, IDI_APPLICATION))
            .unwrap_or_default();

        let mut nid = NOTIFYICONDATAW {
            cbSize: std::mem::size_of::<NOTIFYICONDATAW>() as u32,
            hWnd: hwnd,
            uID: TRAY_ICON_ID,
            uFlags: NIF_ICON | NIF_MESSAGE | NIF_TIP,
            uCallbackMessage: WM_TRAY_ICON,
            hIcon: icon,
            ..Default::default()
        };

        let tip = "Quota Memes — AI Token Overlay";
        for (dst, src) in nid.szTip.iter_mut().zip(tip.encode_utf16()) {
            *dst = src;
        }
        let _ = Shell_NotifyIconW(NIM_ADD, &nid);
    }
}

pub fn remove_tray_icon(hwnd: HWND) {
    unsafe {
        let nid = NOTIFYICONDATAW {
            cbSize: std::mem::size_of::<NOTIFYICONDATAW>() as u32,
            hWnd: hwnd,
            uID: TRAY_ICON_ID,
            ..Default::default()
        };
        let _ = Shell_NotifyIconW(NIM_DELETE, &nid);
    }
}

pub fn show_daily_summary_balloon(
    hwnd: HWND,
    lang: LanguageCode,
    summary: &DailySummaryPayload,
    currency: CurrencyCode,
    vnd_rate: f64,
) {
    let title = match (lang, summary.is_catchup) {
        (LanguageCode::Vi, true) => format!("Tổng kết ngày hôm qua · {}", summary.date),
        (LanguageCode::Vi, false) => format!("Tổng kết cuối ngày · {}", summary.date),
        (LanguageCode::En, true) => format!("Yesterday's Summary · {}", summary.date),
        (LanguageCode::En, false) => format!("Daily Summary · {}", summary.date),
    };
    let item_label = item_name(lang, &summary.item.id, Some(&summary.item.name));
    let money = format_money(summary.total_spent_usd, currency, vnd_rate);
    let tokens = format_compact_tokens(summary.total_tokens as f64);
    let hint = if lang == LanguageCode::Vi {
        "Nhấn để mở Studio"
    } else {
        "Click to open Studio"
    };
    let body = format!(
        "{:.2} {} (+{}) · {} · {} tokens — {}",
        summary.exact_units, item_label, summary.whole_count, money, tokens, hint
    );

    unsafe {
        let mut nid = NOTIFYICONDATAW {
            cbSize: std::mem::size_of::<NOTIFYICONDATAW>() as u32,
            hWnd: hwnd,
            uID: TRAY_ICON_ID,
            uFlags: NIF_INFO,
            dwInfoFlags: NIIF_INFO,
            ..Default::default()
        };
        let title_cap = nid.szInfoTitle.len().saturating_sub(1);
        for (dst, src) in nid.szInfoTitle[..title_cap]
            .iter_mut()
            .zip(title.encode_utf16())
        {
            *dst = src;
        }
        let body_cap = nid.szInfo.len().saturating_sub(1);
        for (dst, src) in nid.szInfo[..body_cap].iter_mut().zip(body.encode_utf16()) {
            *dst = src;
        }
        let _ = Shell_NotifyIconW(NIM_MODIFY, &nid);
    }
}

pub fn is_windows_startup_enabled() -> bool {
    unsafe {
        let mut hkey = HKEY::default();
        if RegOpenKeyExW(HKEY_CURRENT_USER, RUN_REG_SUBKEY, Some(0), KEY_READ, &mut hkey)
            != ERROR_SUCCESS
        {
            return false;
        }
        let mut size = 0u32;
        let exists = RegQueryValueExW(hkey, RUN_VALUE_NAME, None, None, None, Some(&mut size))
            == ERROR_SUCCESS;
        let _ = RegCloseKey(hkey);
        exists
    }
}

pub fn set_windows_startup_enabled(enable: bool) {
    unsafe {
        let mut hkey = HKEY::default();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            RUN_REG_SUBKEY,
            Some(0),
            KEY_WRITE,
            &mut hkey,
        ) != ERROR_SUCCESS
        {
            return;
        }

        if enable {
            let launcher_cmd = std::env::current_exe()
                .ok()
                .and_then(|p| p.parent().map(|d| d.join("QuotaMemes.exe")))
                .map(|p| format!("\"{}\" --overlay-only", p.display()))
                .unwrap_or_else(|| "\"QuotaMemes.exe\" --overlay-only".to_string());
            let wide = to_wide(&launcher_cmd);
            let bytes = std::slice::from_raw_parts(wide.as_ptr() as *const u8, wide.len() * 2);
            let _ = RegSetValueExW(hkey, RUN_VALUE_NAME, Some(0), REG_SZ, Some(bytes));
        } else {
            let _ = RegDeleteValueW(hkey, RUN_VALUE_NAME);
        }
        let _ = RegCloseKey(hkey);
    }
}

pub fn show_tray_context_menu(hwnd: HWND, lang: LanguageCode, muted: bool) {
    let startup = is_windows_startup_enabled();
    let is_vi = lang == LanguageCode::Vi;

    let lbl_studio = if is_vi {
        "Mở Cài đặt (Studio)"
    } else {
        "Open Settings (Studio)"
    };
    let lbl_spam = if is_vi {
        "Thử mưa vật phẩm (Spam)"
    } else {
        "Test Item Rain (Spam)"
    };
    let lbl_sync = if is_vi {
        "Cập nhật giá Model ngay"
    } else {
        "Update Model Prices Now"
    };
    let lbl_mute = if muted {
        if is_vi { "Bật tiếng" } else { "Unmute" }
    } else if is_vi {
        "Tắt tiếng"
    } else {
        "Mute"
    };
    let lbl_startup = if is_vi {
        "Khởi động cùng Windows"
    } else {
        "Launch at Windows Startup"
    };
    let lbl_quit = if is_vi {
        "Thoát Quota Memes"
    } else {
        "Quit Quota Memes"
    };

    unsafe {
        let Ok(hmenu) = CreatePopupMenu() else {
            return;
        };
        let _ = AppendMenuW(hmenu, MF_STRING, CMD_TRAY_OPEN_STUDIO, PCWSTR(to_wide(lbl_studio).as_ptr()));
        let _ = AppendMenuW(hmenu, MF_STRING, CMD_TRAY_TEST_RAIN, PCWSTR(to_wide(lbl_spam).as_ptr()));
        let _ = AppendMenuW(hmenu, MF_STRING, CMD_TRAY_SYNC_PRICES, PCWSTR(to_wide(lbl_sync).as_ptr()));
        let _ = AppendMenuW(hmenu, MF_SEPARATOR, 0, PCWSTR::null());
        let _ = AppendMenuW(hmenu, MF_STRING, CMD_TRAY_TOGGLE_MUTE, PCWSTR(to_wide(lbl_mute).as_ptr()));
        let _ = AppendMenuW(
            hmenu,
            MF_STRING | if startup { MF_CHECKED } else { MF_UNCHECKED },
            CMD_TRAY_TOGGLE_STARTUP,
            PCWSTR(to_wide(lbl_startup).as_ptr()),
        );
        let _ = AppendMenuW(hmenu, MF_SEPARATOR, 0, PCWSTR::null());
        let _ = AppendMenuW(hmenu, MF_STRING, CMD_TRAY_QUIT, PCWSTR(to_wide(lbl_quit).as_ptr()));

        let mut pt = POINT::default();
        let _ = GetCursorPos(&mut pt);
        let _ = SetForegroundWindow(hwnd);
        let _ = TrackPopupMenu(
            hmenu,
            TPM_LEFTALIGN | TPM_BOTTOMALIGN | TPM_RIGHTBUTTON,
            pt.x,
            pt.y,
            Some(0),
            hwnd,
            None,
        );
        let _ = DestroyMenu(hmenu);
    }
}
