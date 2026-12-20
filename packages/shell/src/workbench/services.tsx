import type { ResolvedTree, SaveState, Settings } from "@morphea/core";
import type { ActiveEditor, KeybindingTable, PluginHost, Workspace } from "@morphea/plugin-api";
import type { DockviewApi } from "dockview-react";
import { icons, type LucideProps } from "lucide-react";
import { createContext, useCallback, useContext, useSyncExternalStore, type ReactElement } from "react";
import type { AppearanceController } from "../appearance";
import type { LinkIndex } from "../knowledge/link-index";
import type { SearchIndex } from "../knowledge/search-index";
import type { AssetUrls } from "../assets/assets";
import type { SpaceSession } from "../session";
import type { UiState, UiStore } from "./store";

export interface OpenOptions {
  /** Aba provisória (itálico), substituída pela próxima pré-visualização. */
  preview?: boolean;
  /** Abre num grupo novo, à direita. */
  split?: boolean;
  /** Aberto pela Lixeira: somente leitura, e a aba não fecha por estar na lixeira. */
  fromTrash?: boolean;
}

/** Tudo de que os componentes do shell precisam, num só lugar. */
export interface WorkbenchServices {
  readonly session: SpaceSession;
  readonly host: PluginHost;
  readonly settings: Settings;
  readonly appearance: AppearanceController;
  readonly ui: UiStore;
  readonly workspace: Workspace;
  readonly isMac: boolean;
  /** Editores montados, por id de aba. */
  readonly editors: Map<string, ActiveEditor>;
  readonly dock: { api: DockviewApi | null };
  /** Wikilinks do Space, para backlinks e para seguir links (ADR-028). */
  readonly links: LinkIndex;
  /** Busca no Space (ADR-029). */
  readonly search: SearchIndex;
  /** Anexos para os editores (ADR-040). */
  readonly assets: AssetUrls;
  /** Atalhos em vigor: padrões dos comandos com as trocas do app e do usuário. */
  keybindings(): KeybindingTable;
  openDocument(id: string, options?: OpenOptions): void;
  /** Volta para a tela de escolha de Space. */
  switchSpace(): void;
  /** Entrega um arquivo gerado (exportação). false = a pessoa cancelou. */
  saveFile(name: string, data: Uint8Array, mimeType: string): Promise<boolean>;
}

const ServicesContext = createContext<WorkbenchServices | null>(null);

export const ServicesProvider = ServicesContext.Provider;

export function useServices(): WorkbenchServices {
  const services = useContext(ServicesContext);
  if (!services) throw new Error("useServices fora do Workbench");
  return services;
}

export function useUi<T>(select: (state: UiState) => T): T {
  const { ui } = useServices();
  return useSyncExternalStore(ui.subscribe, () => select(ui.get()));
}

/** Árvore resolvida do Space; re-renderiza a cada mudança. */
export function useTree(): ResolvedTree {
  const { session } = useServices();
  const subscribe = useCallback(
    (onChange: () => void) => session.tree.events.on("tree.changed", onChange),
    [session],
  );
  return useSyncExternalStore(subscribe, () => session.tree.resolved());
}

export function useSaveState(): SaveState {
  const { session } = useServices();
  const subscribe = useCallback((onChange: () => void) => session.onSaveState(onChange), [session]);
  return useSyncExternalStore(subscribe, () => session.saveState);
}

export function useSetting<T>(id: string): T {
  const { settings } = useServices();
  const subscribe = useCallback((onChange: () => void) => settings.watch([id], onChange), [settings, id]);
  return useSyncExternalStore(subscribe, () => settings.get<T>(id));
}

/** Ícone Lucide pelo nome ("file-text"), como os plugins informam. */
export function Icon({ name, ...props }: { name: string } & LucideProps): ReactElement {
  const pascal = name.replace(/(^|-)([a-z0-9])/g, (_m, _d, c: string) => c.toUpperCase());
  const Component = icons[pascal as keyof typeof icons] ?? icons.File;
  return <Component size={16} strokeWidth={1.75} aria-hidden {...props} />;
}
