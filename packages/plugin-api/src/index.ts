/**
 * API pública de plugins do MORPHÈA (ADR-015).
 *
 * Tudo o que for exportado daqui é contrato público e versionado. Os módulos
 * próprios (Nota, Canvas, Grafo) usam esta mesma API, como um plugin da comunidade.
 *
 * O Yjs também é exportado daqui (ADR-020): o conteúdo de cada documento é um
 * `Y.Doc`, e plugin e app precisam usar a mesma cópia da biblioteca. Plugins
 * importam `Y` desta API, nunca de "yjs" direto.
 */
export * as Y from "yjs";
export { PLUGIN_API_VERSION, isApiCompatible, parseVersion } from "./version";
export { checkManifest, isValidPluginId, ownsId, type PluginManifest, type PluginPermission } from "./manifest";
export { Registry, RegistryError } from "./registry";
export { findTags, normalizeTag, tagMatches, type FoundTag } from "./tags";
export {
  formatKeybinding,
  keybindingFromEvent,
  KeybindingTable,
  normalizeKeybinding,
  type KeybindingConflict,
  type KeyPress,
} from "./keybindings";
export type {
  ActiveEditor,
  CommandDefinition,
  Disposable,
  DocumentExporter,
  DocumentSummary,
  DocumentTypeDefinition,
  EditorContext,
  DocumentAssets,
  EditorInstance,
  EmbedContext,
  ExportContext,
  FileImporter,
  ImportedFile,
  IndexedContent,
  LinkRef,
  LinkRename,
  HeadingRename,
  IndexedBlock,
  PropertyDefinition,
  ResolvedLink,
  SettingDefinition,
  ToolDefinition,
  ViewContext,
  ViewDefinition,
  ViewLocation,
  Workspace,
} from "./contributions";
export {
  definePlugin,
  PLUGIN_SETTINGS,
  PluginHost,
  type PluginContext,
  type PluginDefinition,
  type PluginHostEvents,
  type PluginHostOptions,
  type PluginState,
  type PluginStatus,
} from "./host";
