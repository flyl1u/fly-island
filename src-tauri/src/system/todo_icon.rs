use std::{fs, io::ErrorKind, path::Path};
use tauri::WebviewWindow;
use tauri_plugin_dialog::DialogExt;

const TEMPLATE: &str = include_str!("../../../src/features/todos/icons/todo-icon-template.svg");

/// The native picker provides the destination and handles overwrite confirmation.
#[tauri::command]
pub async fn save_todo_icon_template(window: WebviewWindow, title: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title(title)
            .add_filter("SVG", &["svg"])
            .set_file_name("fly-island-todo-icon.svg")
            .blocking_save_file();
        let Some(picked) = picked else { return Ok(None) };
        let path = picked.into_path().map_err(|error| error.to_string())?;
        write_template(&path)?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|error| error.to_string())?
}

fn write_template(path: &Path) -> Result<(), String> {
    if !path.is_absolute()
        || !path.extension().is_some_and(|extension| extension.eq_ignore_ascii_case("svg"))
    {
        return Err("Choose an absolute path ending in .svg.".into());
    }
    match fs::symlink_metadata(path) {
        Ok(metadata) if !metadata.is_file() => return Err("Choose a regular SVG file.".into()),
        Ok(_) => {}
        Err(error) if error.kind() == ErrorKind::NotFound => {}
        Err(error) => return Err(error.to_string()),
    }
    fs::write(path, TEMPLATE).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_the_template_to_the_chosen_svg_path() {
        let dir = std::env::temp_dir().join(format!("fly-island-todo-icon-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("my-todo.SVG");
        let other = dir.join("not-an-svg.txt");
        assert!(write_template(&other).is_err());
        assert!(!other.exists());
        assert!(write_template(Path::new("relative.svg")).is_err());
        write_template(&path).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), TEMPLATE);
        fs::remove_file(path).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
