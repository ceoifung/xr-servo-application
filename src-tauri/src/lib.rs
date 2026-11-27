mod bus;
mod extension;
mod model;
mod protocol;

use std::sync::Mutex;
use std::time::Duration;

use model::*;
use tauri::{Manager, State, webview::PageLoadEvent};

struct AppState {
    session: Mutex<bus::Session>,
}

#[tauri::command]
fn fetch_catalog(url: String) -> Result<Catalog, String> {
    let text = bus::fetch_text(&url)?;
    serde_json::from_str(&text).map_err(|err| format!("目录不是合法的 JSON：{err}"))
}

#[tauri::command]
fn load_extension(state: State<AppState>, url: String) -> Result<ExtensionInfo, String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    bus::load_extension(&mut session, &url)
}

#[tauri::command]
fn install_extension(state: State<AppState>, source: String, url: String) -> Result<ExtensionInfo, String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    bus::install_extension(&mut session, &source, &url)
}

#[tauri::command]
fn list_ports() -> Result<Vec<String>, String> {
    bus::list_ports()
}

#[tauri::command]
fn connect(state: State<AppState>, port: String, baud: u32) -> Result<(), String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    bus::connect(&mut session, &port, baud)
}

#[tauri::command]
fn disconnect(state: State<AppState>) -> Result<(), String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    bus::disconnect(&mut session);
    Ok(())
}

#[tauri::command]
fn ping(state: State<AppState>, id: u8) -> Result<bool, String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    bus::ping(&mut session, id)
}

#[tauri::command]
fn read_register(state: State<AppState>, id: u8, address: u16) -> Result<f64, String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    bus::read_register(&mut session, id, address)
}

#[tauri::command]
fn write_register(state: State<AppState>, id: u8, address: u16, value: f64) -> Result<(), String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    bus::write_register(&mut session, id, address, value)
}

#[tauri::command]
fn read_all(state: State<AppState>, id: u8) -> Result<Vec<RegisterValue>, String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    bus::read_all(&mut session, id)
}

#[tauri::command]
fn poll(state: State<AppState>, id: u8) -> Result<Vec<Sample>, String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    bus::poll(&mut session, id)
}

#[tauri::command]
fn run_action(
    state: State<AppState>,
    id: u8,
    action: String,
    position: f64,
    speed: f64,
    accel: f64,
    baud: u32,
    new_id: u8,
) -> Result<ActionResult, String> {
    let mut session = state.session.lock().map_err(|err| err.to_string())?;
    bus::run_action(
        &mut session,
        bus::ActionRequest {
            id,
            action,
            position,
            speed,
            accel,
            baud,
            new_id,
        },
    )
}

#[tauri::command]
fn app_target() -> String {
    format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH)
}

#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    open::that(url).map_err(|err| err.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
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
            ping,
            read_register,
            write_register,
            read_all,
            poll,
            run_action,
            app_target,
            open_external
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
