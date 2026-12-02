use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // No custom commands. Pinning the window above everything else, the one
        // thing the desktop build offers that the web build cannot, goes through
        // Tauri's own window API and the single permission in capabilities/.
        .setup(|app| {
            // The window is created hidden in tauri.conf.json and shown here, so
            // the first frame the user sees is the rendered shelf rather than a
            // white rectangle.
            if let Some(window) = app.get_webview_window("main") {
                window.show()?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Trinket failed to start");
}
