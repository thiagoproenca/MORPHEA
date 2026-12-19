/**
 * Shell do MORPHÈA (M0, passo 6): janela no estilo VS Code e Obsidian.
 *
 * Regra de fronteira: o shell nunca importa módulos (mod-*) nem adaptadores de
 * armazenamento (store-*). Recebe o Space aberto como `SpaceSession` e os
 * tipos de documento, vistas e comandos pelos registros do `PluginHost`.
 */
export { AppearanceController, type AppearanceControllerOptions } from "./appearance";
export type { CloseHook, SpaceSession } from "./session";
export { Workbench, type WorkbenchProps } from "./workbench/Workbench";
export { fuzzyMatch, rankBy, normalizeForSearch, type FuzzyMatch } from "./workbench/fuzzy";
export { WORKSPACE_PATH, readWorkspaceFile, serializeWorkspace, writeWorkspaceFile, type LayoutBackup, type WorkspaceFile } from "./workbench/workspace-file";
