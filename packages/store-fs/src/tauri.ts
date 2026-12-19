import * as tauri from "@tauri-apps/plugin-fs";
import type { FileSystem } from "./fs-space-store";

/**
 * O sistema de arquivos do app desktop, pelo plugin de arquivos do Tauri.
 * O Tauri só deixa mexer nas pastas autorizadas: a de configurações do app e
 * as que o usuário escolheu no seletor (lembradas entre aberturas).
 */
export function tauriFileSystem(): FileSystem {
  return {
    readFile: (path) => tauri.readFile(path),
    writeFile: (path, data) => tauri.writeFile(path, data),
    rename: (from, to) => tauri.rename(from, to),
    remove: (path) => tauri.remove(path),
    mkdir: (path) => tauri.mkdir(path, { recursive: true }),
    readDir: (path) => tauri.readDir(path),
    exists: (path) => tauri.exists(path),
  };
}
