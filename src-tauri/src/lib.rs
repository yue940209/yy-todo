//! YY Todo 的 macOS 壳。前端逻辑全部在 src/（原版代码），这里只负责：
//! 托盘、全局快捷键、程序坞图标开关、首次启动把岛放到屏幕顶部居中。

use std::{fs, path::PathBuf};

use serde_json::Value;
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// 展开后面板的宽度，和前端 app.js 里的 PANEL_W 一致，用来让面板在屏幕上水平居中。
const PANEL_W: f64 = 340.0;
const CAP_H: f64 = 36.0;
/// 岛顶边离菜单栏的距离（逻辑像素）。
const TOP_GAP: f64 = 4.0;

fn prefs_path(app: &AppHandle) -> PathBuf {
    let dir = app
        .path()
        .app_config_dir()
        .unwrap_or_else(|_| app.path().app_data_dir().unwrap_or_else(|_| PathBuf::from(".")));
    dir.join("prefs.json")
}

fn read_prefs(app: &AppHandle) -> Value {
    fs::read_to_string(prefs_path(app))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| Value::Object(Default::default()))
}

fn write_prefs(app: &AppHandle, prefs: &Value) {
    let path = prefs_path(app);
    if let Some(dir) = path.parent() {
        let _ = fs::create_dir_all(dir);
    }
    let _ = fs::write(path, prefs.to_string());
}

/* ---------- Obsidian：把"近 7 天完成"的 Markdown 存进库里的一篇文档 ---------- */

const OBSIDIAN_FILE: &str = "YY Todo 完成记录.md";
const OBSIDIAN_SUBDIR: &str = "raw/sources";

/// 从 Obsidian 自己的配置里找当前打开的库，拼出默认文档路径。
fn obsidian_default_path() -> Option<PathBuf> {
    let home = std::env::var_os("HOME").map(PathBuf::from)?;
    let cfg = fs::read_to_string(home.join("Library/Application Support/obsidian/obsidian.json")).ok()?;
    let v: Value = serde_json::from_str(&cfg).ok()?;
    let vaults = v.get("vaults")?.as_object()?;
    let pick = vaults
        .values()
        .find(|x| x.get("open").and_then(Value::as_bool).unwrap_or(false))
        .or_else(|| vaults.values().next())?;
    let vault = PathBuf::from(pick.get("path")?.as_str()?);
    Some(vault.join(OBSIDIAN_SUBDIR).join(OBSIDIAN_FILE))
}

fn obsidian_path(app: &AppHandle) -> Option<PathBuf> {
    read_prefs(app)
        .get("obsidian_path")
        .and_then(Value::as_str)
        .map(PathBuf::from)
        .or_else(obsidian_default_path)
}

fn set_obsidian_path_pref(app: &AppHandle, path: &PathBuf) {
    let mut prefs = read_prefs(app);
    prefs["obsidian_path"] = Value::String(path.to_string_lossy().to_string());
    write_prefs(app, &prefs);
}

/// 给人看的路径：家目录写成 ~
fn show_path(p: &std::path::Path) -> String {
    if let Some(home) = std::env::var_os("HOME") {
        if let Ok(rest) = p.strip_prefix(std::path::Path::new(&home)) {
            return format!("~/{}", rest.to_string_lossy());
        }
    }
    p.to_string_lossy().to_string()
}

/// 当前 Obsidian 库所在的文件夹（没装 Obsidian 或没打开过库则没有）
fn obsidian_vault_dir() -> Option<PathBuf> {
    obsidian_default_path()?.ancestors().nth(2).map(PathBuf::from)
}

/// 页面里问“现在存到哪”：path 是完整路径，display 是给人看的，custom 表示是不是手动改过
#[tauri::command]
fn obsidian_where(app: AppHandle) -> Result<Value, String> {
    let custom = read_prefs(&app)
        .get("obsidian_path")
        .and_then(Value::as_str)
        .map(PathBuf::from);
    let path = custom.clone().or_else(obsidian_default_path);
    Ok(serde_json::json!({
        "custom": custom.is_some(),
        "path": path.as_ref().map(|p| p.to_string_lossy().to_string()),
        "display": path.as_ref().map(|p| show_path(p)),
    }))
}

/// 恢复默认：忘掉手动改过的位置，回到“自动找当前打开的库”
#[tauri::command]
fn obsidian_reset(app: AppHandle) -> Result<Value, String> {
    let mut prefs = read_prefs(&app);
    if let Some(o) = prefs.as_object_mut() {
        o.remove("obsidian_path");
    }
    write_prefs(&app, &prefs);
    obsidian_where(app)
}

/// 弹原生"保存"对话框让用户选文档位置；选了就记住。
/// 起始目录：手动改过就用那个文件夹，否则是当前库的根目录，再不行就从默认位置开始
fn pick_obsidian_path(app: &AppHandle) -> Option<PathBuf> {
    use tauri_plugin_dialog::DialogExt;
    let custom = read_prefs(app)
        .get("obsidian_path")
        .and_then(Value::as_str)
        .map(PathBuf::from);
    let dir = custom
        .as_ref()
        .and_then(|p| p.parent().map(PathBuf::from))
        .or_else(obsidian_vault_dir);
    let mut dlg = app
        .dialog()
        .file()
        .set_file_name(OBSIDIAN_FILE)
        .set_title("YY Todo 完成记录 存到哪里");
    if let Some(d) = dir {
        dlg = dlg.set_directory(d);
    }
    let picked = dlg.blocking_save_file()?;
    let path = picked.into_path().ok()?;
    set_obsidian_path_pref(app, &path);
    Some(path)
}

#[tauri::command]
fn obsidian_read(app: AppHandle) -> Result<Option<String>, String> {
    match obsidian_path(&app) {
        Some(p) => Ok(fs::read_to_string(p).ok()),
        None => Ok(None),
    }
}

/// 异步命令：阻塞式对话框不能跑在主线程上。
#[tauri::command]
async fn obsidian_write(app: AppHandle, content: String) -> Result<String, String> {
    let path = match obsidian_path(&app) {
        Some(p) => p,
        None => pick_obsidian_path(&app).ok_or("没有选择保存位置")?,
    };
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    fs::write(&path, content).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
async fn obsidian_pick(app: AppHandle) -> Result<Option<String>, String> {
    Ok(pick_obsidian_path(&app).map(|p| p.to_string_lossy().to_string()))
}

fn dock_icon_enabled(app: &AppHandle) -> bool {
    read_prefs(app)
        .get("dock_icon")
        .and_then(Value::as_bool)
        .unwrap_or(false)
}

fn apply_dock_icon(app: &AppHandle, on: bool) {
    let _ = app.set_activation_policy(if on {
        tauri::ActivationPolicy::Regular
    } else {
        tauri::ActivationPolicy::Accessory
    });
}

#[tauri::command]
fn get_dock_icon(app: AppHandle) -> bool {
    dock_icon_enabled(&app)
}

#[tauri::command]
fn set_dock_icon(app: AppHandle, on: bool) {
    apply_dock_icon(&app, on);
    let mut prefs = read_prefs(&app);
    prefs["dock_icon"] = Value::Bool(on);
    write_prefs(&app, &prefs);
}

/// 在程序上右键时调用：在鼠标位置弹出菜单（程序坞图标开关、退出）。
#[tauri::command]
fn popup_menu(app: AppHandle, menu: tauri::State<'_, Menu<tauri::Wry>>) {
    use tauri::menu::ContextMenu;
    if let Some(w) = app.get_window("main") {
        let _ = menu.inner().popup(w);
    }
}

#[cfg(target_os = "macos")]
fn activate_app() {
    use objc::{class, msg_send, sel, sel_impl};
    unsafe {
        let app: *mut objc::runtime::Object = msg_send![class!(NSApplication), sharedApplication];
        let _: () = msg_send![app, activateIgnoringOtherApps: objc::runtime::YES];
    }
}

#[cfg(not(target_os = "macos"))]
fn activate_app() {}

/// 首次启动：放到主屏顶部正中、菜单栏正下方，再显示窗口。
/// 之后前端会按它自己存在 SQLite 里的位置（settings.pos）恢复到用户拖到的地方。
fn place_island(app: &AppHandle) {
    use tauri::{LogicalSize, PhysicalPosition};
    let Some(w) = app.get_webview_window("main") else {
        return;
    };
    let (x, y) = match w.primary_monitor() {
        Ok(Some(m)) => {
            let wa = m.work_area();
            let sf = m.scale_factor();
            (
                wa.position.x as f64 + (wa.size.width as f64 - PANEL_W * sf) / 2.0,
                wa.position.y as f64 + TOP_GAP * sf,
            )
        }
        _ => (120.0, 30.0),
    };
    let _ = w.set_size(LogicalSize::new(200.0, CAP_H));
    let _ = w.set_position(PhysicalPosition::new(x as i32, y as i32));
    let _ = w.show();
}

/// 从托盘 / 快捷键呼出：窗口一定显示并拿到焦点；面板展开与否交给前端按焦点状态判断。
fn summon_island(app: &AppHandle) {
    let Some(w) = app.get_webview_window("main") else {
        return };
    let _ = w.show();
    let focused = w.is_focused().unwrap_or(false);
    activate_app();
    let _ = w.set_focus();
    // 之前没有焦点：按“打开”处理（展开面板，方便直接输入）；
    // 已经是焦点（比如正在面板里打字）：按“切换”处理，再按一次就收起。
    if focused {
        let _ = app.emit_to("main", "island://toggle", ());
    } else {
        let _ = app.emit_to("main", "island://open", ());
    }
}

fn toggle_dock(item: &CheckMenuItem<tauri::Wry>, app: &AppHandle) {
    let next = !dock_icon_enabled(app);
    apply_dock_icon(app, next);
    let _ = item.set_checked(next);
    let mut prefs = read_prefs(app);
    prefs["dock_icon"] = Value::Bool(next);
    write_prefs(app, &prefs);
}

fn summon_from_menu(app: &AppHandle) {
    summon_island(app)
}

pub fn run() {
    let shortcuts = tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                summon_island(app);
            }
        })
        .build();

    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::new().build())
        .plugin(shortcuts)
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            get_dock_icon,
            set_dock_icon,
            obsidian_read,
            obsidian_write,
            obsidian_pick,
            obsidian_where,
            obsidian_reset,
            popup_menu
        ])
        .setup(|app| {
            apply_dock_icon(app.handle(), dock_icon_enabled(app.handle()));

            // 菜单栏图标右键：只放别处没有入口的两项
            let dock = CheckMenuItem::with_id(
                app,
                "dock",
                "在程序坞显示图标",
                true,
                dock_icon_enabled(app.handle()),
                None::<&str>,
            )?;
            let quit = MenuItem::with_id(app, "quit", "退出 YY Todo", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&dock, &quit])?;
            app.manage(menu.clone());
            let dock_in_menu = dock.clone();

            let mut builder = TrayIconBuilder::with_id("tray");
            if let Some(icon) = app.default_window_icon().cloned() {
                builder = builder.icon(icon);
            }
            builder
                .menu(&menu)
                .show_menu_on_left_click(false)
                .tooltip("YY Todo")
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "dock" => toggle_dock(&dock_in_menu, app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        summon_island(tray.app_handle());
                    }
                })
                .build(app)?;

            // Option + T（Todo）：在任何应用里呼出 / 收起 YY Todo。
            // 不用 Option+空格，它已经被豆包工作台的全局快捷键占用。
            let sc = Shortcut::new(Some(Modifiers::ALT), Code::KeyT);
            app.global_shortcut().register(sc)?;

            place_island(app.handle());
            Ok(())
        })
        .on_window_event(|window, event| {
            match event {
                // 前端的“退出”按钮走 win.close()：窗口一关，整个应用跟着退出
                WindowEvent::Destroyed => {
                    let app = window.app_handle().clone();
                    tauri::async_runtime::spawn(async move { app.exit(0) });
                }
                _ => {}
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
