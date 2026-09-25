// The whole app is the web UI in ../dist. Rust opens the window, keeps each
// plan as a file on disk (plans.rs), and provides native save dialogs for
// "Save to file" and image exports.
mod plans;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![plans::load_plans, plans::save_plan, plans::delete_plan])
        .run(tauri::generate_context!())
        .expect("error while running Roomy");
}
