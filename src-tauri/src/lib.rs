// The whole app is the web UI in ../dist. Rust opens the window, keeps each
// plan as a file on disk (plans.rs), provides native save dialogs for "Save
// to file" and image exports, and installs signed updates from the website.
mod plans;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![plans::load_plans, plans::save_plan, plans::delete_plan])
        .run(tauri::generate_context!())
        .expect("error while running Roomy");
}
