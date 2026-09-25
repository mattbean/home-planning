//! Plans on disk: one JSON file per plan in the app's data folder
//! (~/Library/Application Support/com.mattbean.roomy/Plans). These files are
//! the lasting copy; the web UI's localStorage is only a fast cache of them.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Manager};

#[derive(Serialize, Debug)]
pub struct StoredPlan {
    pub id: String,
    pub json: String,
    /// When the plan was last changed, in milliseconds since 1970 (the file's modified time).
    pub updated: u64,
}

fn plans_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("Plans");
    fs::create_dir_all(&dir).map_err(|e| format!("Couldn't create {}: {e}", dir.display()))?;
    Ok(dir)
}

/// Plan ids come from the UI; allowing only these characters keeps every
/// path inside the plans folder.
fn plan_file(dir: &Path, id: &str) -> Result<PathBuf, String> {
    let valid = !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if !valid {
        return Err(format!("Not a valid plan id: {id:?}"));
    }
    Ok(dir.join(format!("{id}.json")))
}

pub fn load_all(dir: &Path) -> Result<Vec<StoredPlan>, String> {
    let mut plans = Vec::new();
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let Ok(entry) = entry else { continue };
        let path = entry.path();
        // Skips the Deleted folder and any leftover .tmp file from an interrupted write.
        if path.extension().and_then(|e| e.to_str()) != Some("json") || !path.is_file() {
            continue;
        }
        let Some(id) = path.file_stem().and_then(|s| s.to_str()).map(str::to_owned) else { continue };
        let (Ok(json), Ok(meta)) = (fs::read_to_string(&path), entry.metadata()) else {
            eprintln!("Roomy: couldn't read {}", path.display());
            continue;
        };
        let updated = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64);
        plans.push(StoredPlan { id, json, updated });
    }
    Ok(plans)
}

/// Writes a temporary file, flushes it to disk, then renames it over the old
/// file, so a crash or power cut leaves either the old plan or the new one.
pub fn save(dir: &Path, id: &str, json: &str, updated: u64) -> Result<(), String> {
    let path = plan_file(dir, id)?;
    let tmp = dir.join(format!("{id}.json.tmp"));
    let write = || -> std::io::Result<()> {
        let mut file = fs::File::create(&tmp)?;
        file.write_all(json.as_bytes())?;
        file.set_modified(UNIX_EPOCH + Duration::from_millis(updated))?;
        file.sync_all()?;
        fs::rename(&tmp, &path)
    };
    write().map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("Couldn't save {}: {e}", path.display())
    })
}

/// Moves the plan to Plans/Deleted instead of removing it, so it can be recovered.
pub fn delete(dir: &Path, id: &str) -> Result<(), String> {
    let path = plan_file(dir, id)?;
    if !path.exists() {
        return Ok(());
    }
    let deleted = dir.join("Deleted");
    fs::create_dir_all(&deleted).map_err(|e| e.to_string())?;
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
    fs::rename(&path, deleted.join(format!("{id}-{stamp}.json"))).map_err(|e| format!("Couldn't delete {}: {e}", path.display()))
}

/// One plan's file, or None if there's no such plan.
pub fn load_one(dir: &Path, id: &str) -> Result<Option<StoredPlan>, String> {
    let path = plan_file(dir, id)?;
    let Ok(meta) = fs::metadata(&path) else { return Ok(None) };
    let json = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let updated = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64);
    Ok(Some(StoredPlan { id: id.to_owned(), json, updated }))
}

/// A request from the MCP server to show a plan (Plans/.open), if one was
/// made in the last five minutes. Reading it removes it.
pub fn take_request(dir: &Path) -> Option<String> {
    #[derive(serde::Deserialize)]
    struct Request {
        id: String,
        at: u64,
    }
    let path = dir.join(".open");
    let text = fs::read_to_string(&path).ok()?;
    let _ = fs::remove_file(&path);
    let Request { id, at } = serde_json::from_str(&text).ok()?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    (now.saturating_sub(at) < 5 * 60 * 1000 && plan_file(dir, &id).is_ok()).then_some(id)
}

/// Watches the plans folder, so plans Claude edits through the MCP server show
/// up live. The UI hears "plans-changed" (plan ids) and "open-requested".
pub fn watch(app: &AppHandle) -> Result<(), String> {
    use notify::{RecursiveMode, Watcher};
    use tauri::Emitter;
    let dir = plans_dir(app)?;
    let (tx, rx) = std::sync::mpsc::channel::<notify::Event>();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(event) = res {
            let _ = tx.send(event);
        }
    })
    .map_err(|e| e.to_string())?;
    watcher.watch(&dir, RecursiveMode::NonRecursive).map_err(|e| e.to_string())?;
    let app = app.clone();
    std::thread::spawn(move || {
        let _keep_alive = watcher;
        let collect = |event: notify::Event, ids: &mut std::collections::BTreeSet<String>, open: &mut bool| {
            for path in event.paths {
                match path.file_name().and_then(|n| n.to_str()) {
                    Some(".open") => *open = true,
                    Some(name) if name.ends_with(".json") => {
                        ids.insert(name.trim_end_matches(".json").to_owned());
                    }
                    _ => {}
                }
            }
        };
        while let Ok(first) = rx.recv() {
            // A save touches the file a few times; wait for it to settle.
            let (mut ids, mut open) = (std::collections::BTreeSet::new(), false);
            collect(first, &mut ids, &mut open);
            while let Ok(event) = rx.recv_timeout(Duration::from_millis(120)) {
                collect(event, &mut ids, &mut open);
            }
            if !ids.is_empty() {
                let _ = app.emit("plans-changed", ids.into_iter().collect::<Vec<_>>());
            }
            if open {
                let _ = app.emit("open-requested", ());
            }
        }
    });
    Ok(())
}

// Commands without `async` run one at a time on the main thread, so saves
// are written in the order the UI made them.

#[tauri::command]
pub fn load_plans(app: AppHandle) -> Result<Vec<StoredPlan>, String> {
    load_all(&plans_dir(&app)?)
}

#[tauri::command]
pub fn save_plan(app: AppHandle, id: String, json: String, updated: u64) -> Result<(), String> {
    save(&plans_dir(&app)?, &id, &json, updated)
}

#[tauri::command]
pub fn delete_plan(app: AppHandle, id: String) -> Result<(), String> {
    delete(&plans_dir(&app)?, &id)
}

#[tauri::command]
pub fn read_plan(app: AppHandle, id: String) -> Result<Option<StoredPlan>, String> {
    load_one(&plans_dir(&app)?, &id)
}

#[tauri::command]
pub fn take_open_request(app: AppHandle) -> Result<Option<String>, String> {
    Ok(take_request(&plans_dir(&app)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("roomy-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn saves_and_loads_with_the_given_time() {
        let dir = temp_dir("save");
        save(&dir, "abc123", r#"{"name":"A"}"#, 1_700_000_000_123).unwrap();
        save(&dir, "abc123", r#"{"name":"B"}"#, 1_700_000_000_456).unwrap();
        let plans = load_all(&dir).unwrap();
        assert_eq!(plans.len(), 1);
        assert_eq!(plans[0].id, "abc123");
        assert_eq!(plans[0].json, r#"{"name":"B"}"#);
        assert_eq!(plans[0].updated, 1_700_000_000_456);
        assert!(!dir.join("abc123.json.tmp").exists());
    }

    #[test]
    fn refuses_ids_that_could_leave_the_folder() {
        let dir = temp_dir("ids");
        for id in ["", "../escape", "a/b", "a.b", &"x".repeat(65)] {
            assert!(save(&dir, id, "{}", 0).is_err(), "{id:?} should be refused");
        }
        assert!(load_all(&dir).unwrap().is_empty());
    }

    #[test]
    fn ignores_leftover_temp_files_and_folders() {
        let dir = temp_dir("skip");
        fs::write(dir.join("half.json.tmp"), "{").unwrap();
        fs::create_dir_all(dir.join("Deleted")).unwrap();
        save(&dir, "kept", "{}", 0).unwrap();
        let ids: Vec<_> = load_all(&dir).unwrap().into_iter().map(|p| p.id).collect();
        assert_eq!(ids, ["kept"]);
    }

    #[test]
    fn takes_a_recent_open_request_once() {
        let dir = temp_dir("open");
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis();
        fs::write(dir.join(".open"), format!(r#"{{"id":"ab12cd34","at":{now}}}"#)).unwrap();
        assert_eq!(take_request(&dir).as_deref(), Some("ab12cd34"));
        assert_eq!(take_request(&dir), None);
        fs::write(dir.join(".open"), r#"{"id":"ab12cd34","at":1000}"#).unwrap();
        assert_eq!(take_request(&dir), None, "an old request is ignored");
        fs::write(dir.join(".open"), format!(r#"{{"id":"../x","at":{now}}}"#)).unwrap();
        assert_eq!(take_request(&dir), None, "a bad id is ignored");
    }

    #[test]
    fn delete_moves_the_plan_to_deleted() {
        let dir = temp_dir("delete");
        save(&dir, "gone", r#"{"name":"Gone"}"#, 0).unwrap();
        delete(&dir, "gone").unwrap();
        assert!(load_all(&dir).unwrap().is_empty());
        let kept: Vec<_> = fs::read_dir(dir.join("Deleted")).unwrap().collect();
        assert_eq!(kept.len(), 1);
        // Deleting something that isn't there is fine.
        delete(&dir, "gone").unwrap();
    }
}
