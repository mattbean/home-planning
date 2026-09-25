// The whole app is the web UI in ../dist. Rust opens the window, keeps each
// plan as a file on disk and watches that folder (plans.rs), provides native
// save dialogs, installs signed updates from the website, and connects Roomy
// to Claude (claude.rs).
mod claude;
mod plans;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            // Without the watcher Roomy still works; Claude's edits then show on the next launch.
            if let Err(e) = plans::watch(app.handle()) {
                eprintln!("Roomy: couldn't watch the plans folder: {e}");
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            plans::load_plans,
            plans::save_plan,
            plans::delete_plan,
            plans::read_plan,
            plans::take_open_request,
            plans::keep_version,
            claude::mcp_paths,
            claude::install_in_claude_desktop,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Roomy");
}
