// The whole app is the web UI in ../dist. Rust only opens the window and
// provides native save dialogs for "Save to file" and image exports.
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .run(tauri::generate_context!())
        .expect("error while running Roomy");
}
