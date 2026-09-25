//! Connecting Roomy to Claude. The MCP server ships inside the app
//! (Resources/mcp), so it updates along with Roomy.

use serde::Serialize;
use tauri::{AppHandle, Manager};

#[derive(Serialize)]
pub struct McpPaths {
    /// The server Claude Code runs with Node.
    server: String,
    /// The one-click extension for Claude Desktop.
    bundle: String,
}

fn mcp_dir(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(app.path().resource_dir().map_err(|e| e.to_string())?.join("mcp"))
}

#[tauri::command]
pub fn mcp_paths(app: AppHandle) -> Result<McpPaths, String> {
    let dir = mcp_dir(&app)?;
    Ok(McpPaths {
        server: dir.join("roomy-mcp.mjs").to_string_lossy().into_owned(),
        bundle: dir.join("Roomy.mcpb").to_string_lossy().into_owned(),
    })
}

/// Opens the extension, which Claude Desktop offers to install.
#[tauri::command]
pub fn install_in_claude_desktop(app: AppHandle) -> Result<(), String> {
    let bundle = mcp_dir(&app)?.join("Roomy.mcpb");
    if !bundle.exists() {
        return Err("This copy of Roomy doesn't include the Claude extension.".into());
    }
    let status = std::process::Command::new("open").arg("-a").arg("Claude").arg(&bundle).status().map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("Claude Desktop isn't installed. Get it from claude.ai/download, then try again.".into())
    }
}
