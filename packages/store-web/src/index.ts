/**
 * Armazenamento de Spaces no navegador (M0, passo 3b).
 *
 * `BrowserSpaceStore` é o `SpaceStore` sobre uma pasta do navegador: a pasta do
 * disco no Chrome e no Edge, ou o armazenamento privado do navegador em
 * qualquer um. O formato (Yjs) fica em `@morphea/store-yjs`; quem monta o app
 * junta os dois: `openSpace(new BrowserSpaceStore(pasta))`.
 */
export { BrowserSpaceStore } from "./browser-space-store";
export {
  deleteBrowserStorageFolder,
  listBrowserStorageFolders,
  openBrowserStorageFolder,
  pickSpaceFolder,
  queryWriteAccess,
  requestPersistentStorage,
  requestWriteAccess,
  supportsFolderAccess,
  type AccessState,
} from "./access";
export { copyFilesInto, type CopyResult, type FolderFile } from "./copy";
export { SpaceFolderRegistry, type RememberedFolder } from "./registry";
