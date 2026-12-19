/**
 * O app MORPHÈA sem a plataforma (ADR-023). A versão web e o desktop entregam
 * um `Platform` (armazenamento, seletor de pasta, recentes, fechar janela) e
 * chamam `start`; telas, Workbench, plugins e configurações são os mesmos.
 */
export { App } from "./App";
export { boot, type App as AppServices } from "./boot";
export type { CloseGuard, Platform, RecentSpace, SpaceKind, SpaceLocation } from "./platform";
export { openDemo, openLocation, type OpenSpace } from "./spaces";
export type { RecoveryJournal } from "@morphea/store-yjs";
export { start } from "./start";
