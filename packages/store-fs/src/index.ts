/**
 * Armazenamento de Spaces no disco, usado pelo app desktop (M0, passo 8).
 *
 * `FsSpaceStore` é o `SpaceStore` sobre uma pasta do disco; `tauriFileSystem`
 * liga ele ao plugin de arquivos do Tauri. O formato (Yjs) fica em
 * `@morphea/store-yjs`; quem monta o app junta os dois.
 */
export { FsSpaceStore, type FileSystem } from "./fs-space-store";
export { tauriFileSystem } from "./tauri";
