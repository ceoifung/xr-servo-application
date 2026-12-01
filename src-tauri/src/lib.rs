mod bus;
mod extension;
mod model;
mod protocol;
mod script_bus;

use std::sync::Mutex;
use std::time::Duration;

use model::*;
use tauri::{webview::PageLoadEvent, Manager, State};

struct AppState {
    session: Mutex<bus::Session>,
}

#[tauri::command]
async fn fetch_catalog(url: String) -> Result<Catalog, String> {
    let text = bus::fetch_text(&url)?;
    serde_json::from_str(&text).map_err(|err| format!("目录不是合法的 JSON：{err}"))
}

#[tauri::command]
async fn load_extension(state: State<'_, AppState>, url: String) -> Result<ExtensionInfo, String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    bus::load_extension(&mut session, &url)
}

#[tauri::command]
async fn install_extension(
    state: State<'_, AppState>,
    source: String,
    url: String,
) -> Result<ExtensionInfo, String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    bus::install_extension(&mut session, &source, &url)
}

#[tauri::command]
async fn list_ports() -> Result<Vec<String>, String> {
    bus::list_ports()
}

#[tauri::command]
async fn connect(state: State<'_, AppState>, port: String, baud: u32) -> Result<(), String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    bus::connect(&mut session, &port, baud)
}

#[tauri::command]
async fn disconnect(state: State<'_, AppState>) -> Result<(), String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    bus::disconnect(&mut session);
    Ok(())
}

#[tauri::command]
async fn set_port_baud(state: State<'_, AppState>, baud: u32) -> Result<(), String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    bus::set_port_baud(&mut session, baud)
}

#[tauri::command]
async fn ping(state: State<'_, AppState>, id: u32) -> Result<bool, String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    script_bus::ping(&mut session, id)
}

#[tauri::command]
async fn read_register(state: State<'_, AppState>, id: u32, address: u32) -> Result<f64, String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    script_bus::read_register(&mut session, id, address)
}

#[tauri::command]
async fn write_register(
    state: State<'_, AppState>,
    id: u32,
    address: u32,
    value: f64,
) -> Result<(), String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    script_bus::write_register(&mut session, id, address, value)
}

#[tauri::command]
async fn read_all(state: State<'_, AppState>, id: u32) -> Result<Vec<RegisterValue>, String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    script_bus::read_all(&mut session, id)
}

#[tauri::command]
async fn poll(state: State<'_, AppState>, id: u32) -> Result<Vec<Sample>, String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    script_bus::poll(&mut session, id)
}

#[tauri::command]
async fn run_action(
    state: State<'_, AppState>,
    id: u32,
    action: String,
    position: f64,
    speed: f64,
    accel: f64,
    baud: u32,
    new_id: u32,
) -> Result<ActionResult, String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    script_bus::run_action(
        &mut session,
        id,
        new_id,
        action,
        position,
        speed,
        accel,
        baud,
    )
}

#[tauri::command]
async fn inspect_extension(source: String) -> Result<ExtensionInfo, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let info = extension::load_info(&source)?;
        if info.api_version == 2 {
            extension::Runtime::new(&source)?;
        }
        Ok(info)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn preview_extension(
    source: String,
    request: serde_json::Value,
    chunks: Vec<Vec<u8>>,
) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || script_bus::preview(&source, request, chunks))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn app_target() -> String {
    format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH)
}

#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    open::that(url).map_err(|err| err.to_string())
}

#[tauri::command]
async fn open_package_resource(name: String, bytes: Vec<u8>) -> Result<(), String> {
    if bytes.len() > 16 * 1024 * 1024 || name.is_empty() || name.contains(['/', '\\', ':']) {
        return Err("资源文件名或大小无效".into());
    }
    let ext = std::path::Path::new(&name)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    if !["pdf", "txt", "md", "csv", "png", "jpg", "jpeg", "webp"].contains(&ext.as_str()) {
        return Err("这个资源类型请通过导出扩展包取得".into());
    }
    let dir = std::env::temp_dir().join("xr-servo-resources").join(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|e| e.to_string())?
            .as_nanos()
            .to_string(),
    );
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(name);
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    open::that(path).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(AppState {
            session: Mutex::new(bus::Session::new()),
        })
        .invoke_handler(tauri::generate_handler![
            fetch_catalog,
            load_extension,
            install_extension,
            list_ports,
            connect,
            disconnect,
            set_port_baud,
            ping,
            read_register,
            write_register,
            read_all,
            poll,
            run_action,
            inspect_extension,
            preview_extension,
            app_target,
            open_external,
            open_package_resource
        ])
        .on_page_load(|webview, payload| {
            if payload.event() == PageLoadEvent::Finished {
                let window = webview.window();
                let _ = window.show();
                let _ = window.set_focus();
            }
        })
        .setup(|app| {
            let app = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_secs(8));
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("启动小R舵机失败");
}
