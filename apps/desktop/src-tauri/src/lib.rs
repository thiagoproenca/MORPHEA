use tauri::Manager;

/// App desktop do MORPHÈA. Toda a lógica fica no frontend (os mesmos pacotes
/// da versão web); o lado nativo só entrega arquivos, diálogos e a janela.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Uma instância só: duas janelas gravando a mesma pasta de Space
        // sobrescreveriam o trabalho uma da outra. Abrir de novo traz a janela
        // existente para a frente. Precisa ser o primeiro plugin.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_fs::init())
        // Lembra as pastas de Space que o usuário autorizou no seletor.
        // Precisa vir depois do plugin de arquivos.
        .plugin(tauri_plugin_persisted_scope::init())
        .plugin(tauri_plugin_dialog::init())
        // Links externos (Abrir no navegador, links das páginas) no navegador do sistema.
        .plugin(tauri_plugin_opener::init())
        .run(tauri::generate_context!())
        .expect("o MORPHÈA não conseguiu iniciar");
}
