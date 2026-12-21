/**
 * Formato do Space em Yjs (ADR-003, ADR-018). Único pacote que importa `yjs`.
 *
 * Funciona sobre qualquer `SpaceStore` do core: memória nos testes, pasta no
 * navegador ou no desktop. Quem monta o app escolhe o armazenamento e chama
 * `openSpace`.
 */
export {
  ASSET_GRACE_MS,
  AssetError,
  ASSETS_DIR,
  AssetStore,
  MAX_ASSET_BYTES,
  parseAssetRef,
  type AssetInfo,
} from "./assets";
export { AutoSaver, type AutoSaveOptions } from "./autosave";
export {
  DOCS_DIR,
  documentPath,
  FORMAT_VERSION,
  openSpace,
  SPACE_FILE,
  SpaceError,
  YjsSpace,
  type DocumentHandle,
  type StoredDocument,
  type OpenSpaceOptions,
  type RecoveryJournal,
  type SpaceErrorCode,
} from "./space";
export { NODES_KEY, YTreeStore } from "./tree-store";
