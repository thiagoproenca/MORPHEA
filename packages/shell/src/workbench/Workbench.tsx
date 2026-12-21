import { readLayout, type Settings, type SideMode } from "@morphea/core";
import type { ActiveEditor, PluginHost, Workspace } from "@morphea/plugin-api";
import type { DockviewApi } from "dockview-react";
import { Minimize2 } from "lucide-react";
import { createRoot } from "react-dom/client";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import type { AppearanceController } from "../appearance";
import { EditorArea, openDocumentIn, type DocumentPanelParams } from "../editors/EditorArea";
import { Explorer } from "../explorer/Explorer";
import { Backlinks } from "../knowledge/Backlinks";
import { mountEmbed } from "../editors/embed";
import { followLink } from "../knowledge/follow";
import { AssetUrls } from "../assets/assets";
import { downloadFile } from "../export/download";
import { LinkIndex } from "../knowledge/link-index";
import { Search } from "../knowledge/Search";
import { SearchIndex } from "../knowledge/search-index";
import { documentSummaries, resolveLink } from "../knowledge/links";
import { Trash } from "../trash/Trash";
import type { SpaceSession } from "../session";
import { InformationBar, TaskBar } from "./Bars";
import { CommandPalette } from "./CommandPalette";
import { IndexCache, indexSignature } from "../knowledge/index-cache";
import { registerWorkbenchCommands } from "./commands";
import { installKeyboard } from "./keyboard";
import { ConfirmDialog, Toasts } from "./Overlays";
import { ServicesProvider, useServices, useUi, type WorkbenchServices } from "./services";
import { SettingsDialog } from "../settings/SettingsDialog";
import { effectiveMode, NARROW_WIDTH, SidePanel, SideBarStrip, useDisposition, useNarrow, WindowBar } from "./Sidebar";
import { MAX_RECENT_COMMANDS, MAX_RECENT_DOCS, pushRecent, UiStore } from "./store";
import { Welcome } from "./Welcome";
import { readWorkspaceFile, serializeWorkspace, writeWorkspaceFile, type WorkspaceFile } from "./workspace-file";

export interface WorkbenchProps {
  session: SpaceSession;
  host: PluginHost;
  settings: Settings;
  appearance: AppearanceController;
  /** Volta para a tela de escolha de Space. */
  onSwitchSpace(): void;
  /**
   * Atalhos trocados pelo app. Na versão web, Ctrl+W e Ctrl+N são do navegador
   * e nem chegam à página; o app web troca esses por outros.
   */
  keybindingOverrides?: Readonly<Record<string, string | null>>;
  isMac?: boolean;
  /**
   * Entrega ao app a ponte com a janela (editor ativo, avisos), para o
   * `PluginHost` repassar aos plugins; `null` quando o Workbench sai.
   */
  onWorkspace?(workspace: Workspace | null): void;
  /** Como salvar um arquivo gerado; sem isto, o navegador baixa. */
  saveFile?(name: string, data: Uint8Array, mimeType: string): Promise<boolean>;
  /** Como abrir um endereço externo; sem isto, uma aba nova do navegador. */
  openExternal?(url: string): void;
}

const LAYOUT_SAVE_DELAY = 800;

/** A janela do MORPHÈA para um Space aberto. */
export function Workbench(props: WorkbenchProps): ReactElement {
  const { session, host, settings, appearance } = props;
  const editorsRef = useRef(new Map<string, ActiveEditor>());
  const dockRef = useRef<{ api: DockviewApi | null }>({ api: null });
  const [dockApi, setDockApi] = useState<DockviewApi | null>(null);

  const services = useMemo<WorkbenchServices>(() => {
    const ui = new UiStore();
    const overrides = props.keybindingOverrides ?? {};
    // Cache do conteúdo lido (ADR-044): só decodifica o que mudou desde a última abertura.
    const cache = session.indexCache ? new IndexCache(session.indexCache, indexSignature(host)) : undefined;
    const links = new LinkIndex(session, host, cache);
    // Criada antes de começar a ler: recebe o conteúdo de cada documento lido.
    const search = new SearchIndex(session.tree, links);
    const assets = new AssetUrls(session.assets, (name, data, mime) => (props.saveFile ?? downloadFile)(name, data, mime));
    links.onHeadingRenamed = ({ to, links: count }) =>
      ui.toast(`${count} ${count === 1 ? "link atualizado" : "links atualizados"} para o título “${to}”`);
    links.onRenamed = ({ to, links: count, documents }) =>
      ui.toast(
        `${count} ${count === 1 ? "link atualizado" : "links atualizados"} para “${to}” em ${documents} ${documents === 1 ? "documento" : "documentos"}`,
      );
    const workspace: Workspace = {
      activeEditor: () => {
        const id = dockRef.current.api?.activePanel?.id;
        return id ? editorsRef.current.get(id) : undefined;
      },
      notify: (message, kind) => ui.toast(message, kind),
      documents: () => documentSummaries(session.tree.resolved()),
      resolveLink: (link) => resolveLink(session.tree.resolved(), link),
      followLink: (link, from) => followLink(s, links, link, from),
      headingsOf: (id) => links.headingsOf(id),
      blocksOf: (id) => links.blocksOf(id),
      // Clicar numa tag abre a busca por ela, como no Obsidian (ADR-048).
      searchTag: (tag) => {
        ui.update({ searchQuery: `tag:${tag.replace(/^#+/, "")}` });
        void host.executeCommand("workbench.search");
      },
      allTags: () => links.allTags(),
      mountEmbed: (container, link, from) => mountEmbed(s, links, container, link, from),
      openExternal: (url) => {
        // Só https: nada de javascript:, file: ou endereços do próprio app.
        if (!/^https:\/\//i.test(url)) return;
        if (props.openExternal) props.openExternal(url);
        else window.open(url, "_blank", "noopener,noreferrer");
      },
      // Também quando o conteúdo lido muda: links para títulos e blocos mostram o texto atual.
      onDocumentsChange: (listener) => {
        const stopTree = session.tree.events.on("tree.changed", () => listener());
        const stopContent = links.onContent(() => listener());
        return () => {
          stopTree();
          stopContent();
        };
      },
    };
    const s: WorkbenchServices = {
      session,
      host,
      settings,
      appearance,
      ui,
      workspace,
      isMac: props.isMac ?? /Mac|iPhone|iPad/.test(navigator.platform),
      editors: editorsRef.current,
      links,
      search,
      assets,
      dock: dockRef.current,
      keybindings: () => host.keybindings(overrides),
      openDocument: (id, options) => openDocumentIn(s, id, options),
      switchSpace: props.onSwitchSpace,
      saveFile: props.saveFile ?? downloadFile,
    };
    return s;
    // A sessão define o Workbench; trocar de Space monta outro.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  // Comandos, vistas do shell, teclado e cor do Space.
  useEffect(() => {
    const stops = [
      registerWorkbenchCommands(services),
      host.views.register({
        id: "workbench.explorer",
        title: "Explorador",
        icon: "files",
        defaultLocation: "left",
        mount(container) {
          const root = createRoot(container);
          root.render(
            <ServicesProvider value={services}>
              <Explorer />
            </ServicesProvider>,
          );
          return { dispose: () => queueMicrotask(() => root.unmount()) };
        },
      }),
      host.views.register({
        id: "workbench.trash",
        title: "Lixeira",
        icon: "trash",
        defaultLocation: "left",
        mount(container) {
          const root = createRoot(container);
          root.render(
            <ServicesProvider value={services}>
              <Trash />
            </ServicesProvider>,
          );
          return { dispose: () => queueMicrotask(() => root.unmount()) };
        },
      }),
      host.views.register({
        id: "workbench.backlinks",
        title: "Backlinks",
        icon: "link",
        defaultLocation: "right",
        mount(container) {
          const root = createRoot(container);
          root.render(
            <ServicesProvider value={services}>
              <Backlinks />
            </ServicesProvider>,
          );
          return { dispose: () => queueMicrotask(() => root.unmount()) };
        },
      }),
      host.views.register({
        id: "workbench.search",
        title: "Busca",
        icon: "search",
        defaultLocation: "left",
        mount(container) {
          const root = createRoot(container);
          root.render(
            <ServicesProvider value={services}>
              <Search />
            </ServicesProvider>,
          );
          return { dispose: () => queueMicrotask(() => root.unmount()) };
        },
      }),
      installKeyboard(services),
      () => services.links.dispose(),
      () => services.search.dispose(),
      () => services.assets.dispose(),
    ];
    void services.links.start();
    appearance.setSpaceColor(session.color);
    props.onWorkspace?.(services.workspace);
    return () => {
      props.onWorkspace?.(null);
      stops.forEach((stop) => stop());
      appearance.setSpaceColor(null);
    };
  }, [services, host, appearance, session]);

  // Documento da aba ativa, para o painel direito (backlinks).
  useEffect(() => {
    if (!dockApi) return;
    const docOf = (panel: { params?: unknown } | undefined) =>
      ((panel?.params as DocumentPanelParams | undefined)?.docId ?? null) as string | null;
    // Também guarda os abertos por último, para o Abrir rápido (Ctrl+P).
    const update = () => {
      const activeDoc = docOf(dockApi.activePanel);
      services.ui.update((s) => ({
        activeDoc,
        ...(activeDoc ? { recentDocs: pushRecent(s.recentDocs, activeDoc, MAX_RECENT_DOCS) } : {}),
      }));
    };
    update();
    const d = dockApi.onDidActivePanelChange(update);
    return () => d.dispose();
  }, [dockApi, services]);

  // Restaura e salva o layout deste Space (.morphea/workspace.json).
  useEffect(() => {
    if (!dockApi) return;
    let cancelled = false;
    let restored = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** Layout pedido e ainda não gravado no arquivo. */
    let pending: WorkspaceFile | null = null;
    let writing: Promise<void> = Promise.resolve();
    const backup = session.layoutBackup;

    const snapshot = (): WorkspaceFile => {
      const s = services.ui.get();
      return {
        version: 1,
        layout: dockApi.toJSON(),
        sidebar: { visible: s.sidebarVisible, width: s.sidebarWidth, view: s.leftView },
        rightVisible: s.rightVisible,
        right: { width: s.rightWidth, view: s.rightView },
        expanded: [...s.expanded],
        recent: { documents: s.recentDocs, commands: s.recentCommands },
      };
    };
    const writeNow = (): Promise<void> => {
      clearTimeout(timer);
      const data = pending;
      if (!data) return writing;
      writing = writing.then(async () => {
        try {
          await writeWorkspaceFile(session.files, data);
          // Só tira a cópia se nada mais novo foi pedido enquanto gravava.
          if (pending === data) {
            pending = null;
            try {
              backup?.journal.remove(backup.key);
            } catch {
              // ignora
            }
          }
        } catch {
          // Layout que não gravou não impede o resto; tenta na próxima mudança.
        }
      });
      return writing;
    };
    const save = () => {
      if (!restored) return;
      pending = snapshot();
      clearTimeout(timer);
      timer = setTimeout(() => void writeNow(), LAYOUT_SAVE_DELAY);
    };
    const stopHook = session.addCloseHook?.({
      pending: () => pending !== null,
      flush: writeNow,
      journal: () => {
        if (!pending || !backup) return;
        try {
          backup.journal.write(backup.key, serializeWorkspace(pending));
        } catch {
          // Sem espaço na cópia: o layout volta ao último gravado.
        }
      },
    });

    void readWorkspaceFile(session.files, backup).then((file) => {
      if (cancelled) return;
      if (file) {
        const narrow = window.innerWidth < NARROW_WIDTH;
        const layout = readLayout(services.settings);
        // Lateral flutuante começa recolhida: aberta, cobriria o documento ao abrir o Space.
        const startsOpen = (side: "left" | "right", visible: boolean) =>
          visible && !narrow && layout[side].mode === "docked";
        services.ui.update({
          sidebarVisible: startsOpen("left", file.sidebar.visible),
          sidebarWidth: file.sidebar.width,
          ...(file.sidebar.view ? { leftView: file.sidebar.view } : {}),
          rightVisible: startsOpen("right", file.rightVisible),
          ...(file.right ? { rightWidth: file.right.width, rightView: file.right.view } : {}),
          expanded: new Set(file.expanded.filter((id) => session.tree.get(id))),
          ...(file.recent
            ? {
                // O que já estava na lista (a aba restaurada) vem antes do que foi salvo.
                recentDocs: [...services.ui.get().recentDocs, ...file.recent.documents]
                  .filter((id, i, all) => all.indexOf(id) === i && session.tree.get(id))
                  .slice(0, MAX_RECENT_DOCS),
                recentCommands: file.recent.commands.slice(0, MAX_RECENT_COMMANDS),
              }
            : {}),
        });
        try {
          if (file.layout) dockApi.fromJSON(file.layout as Parameters<DockviewApi["fromJSON"]>[0]);
        } catch {
          dockApi.clear();
        }
        for (const panel of [...dockApi.panels]) {
          const docId = (panel.params as DocumentPanelParams | undefined)?.docId;
          if (!docId || !session.tree.get(docId)) panel.api.close();
        }
      }
      restored = true;
      // Veio da cópia de segurança: grava no arquivo.
      if (file && backup) {
        pending = snapshot();
        void writeNow();
      }
    });
    const a = dockApi.onDidLayoutChange(save);
    const stopUi = services.ui.subscribe(save);
    return () => {
      cancelled = true;
      a.dispose();
      stopUi();
      stopHook?.();
      // Trocar de Space: grava o layout pendente deste antes de sair.
      if (pending) void writeNow();
    };
  }, [dockApi, services, session]);

  return (
    <ServicesProvider value={services}>
      <Frame
        onDockReady={(api) => {
          dockRef.current.api = api;
          setDockApi(api);
        }}
      />
    </ServicesProvider>
  );
}

function Frame({ onDockReady }: { onDockReady(api: DockviewApi): void }): ReactElement {
  const leftVisible = useUi((s) => s.sidebarVisible);
  const rightVisible = useUi((s) => s.rightVisible);
  const focusMode = useUi((s) => s.focusMode);
  const narrow = useNarrow();
  const { config } = useDisposition();
  const bar = config.barPosition;
  const leftMode = effectiveMode(config, "left", narrow);
  const rightMode = effectiveMode(config, "right", narrow);
  const show = !focusMode;
  const floatingOpen = (leftVisible && leftMode === "floating") || (rightVisible && rightMode === "floating");
  return (
    <div className="mo-workbench flex h-full flex-col bg-frame font-ui text-ui text-fg" data-focus-mode={focusMode || undefined}>
      {show && <TaskBar />}
      {show && bar === "window-top" && <WindowBar position="window-top" />}
      <div className="relative flex min-h-0 flex-1">
        {show && bar === "outer" && <SideBarStrip side="left" position="outer" />}
        {show && leftVisible && leftMode === "docked" && <SidePanel side="left" floating={false} />}
        {show && bar === "inner" && <SideBarStrip side="left" position="inner" />}
        <div className="relative flex min-w-0 flex-1">
          <main className="min-w-0 flex-1" aria-label="Editores">
            <EditorArea onReady={onDockReady} />
          </main>
          {show && floatingOpen && <FloatingScrim narrow={narrow} leftMode={leftMode} rightMode={rightMode} />}
          {show && leftVisible && leftMode === "floating" && <SidePanel side="left" floating />}
          {show && rightVisible && rightMode === "floating" && <SidePanel side="right" floating />}
        </div>
        {show && bar === "inner" && <SideBarStrip side="right" position="inner" />}
        {show && rightVisible && rightMode === "docked" && <SidePanel side="right" floating={false} />}
        {show && bar === "outer" && <SideBarStrip side="right" position="outer" />}
      </div>
      {show && bar === "window-bottom" && <WindowBar position="window-bottom" />}
      {show && <InformationBar />}
      {focusMode && <FocusExit />}
      <CommandPalette />
      <SettingsDialog />
      <ConfirmDialog />
      <Welcome />
      <Toasts />
    </div>
  );
}

/** Clicar fora de uma lateral flutuante, ou Esc, recolhe. Na janela estreita, escurece o documento. */
function FloatingScrim(props: { narrow: boolean; leftMode: SideMode; rightMode: SideMode }): ReactElement {
  const { ui } = useServices();
  const close = useCallback(() => {
    ui.update((s) => ({
      sidebarVisible: props.leftMode === "floating" ? false : s.sidebarVisible,
      rightVisible: props.rightMode === "floating" ? false : s.rightVisible,
    }));
  }, [ui, props.leftMode, props.rightMode]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !ui.get().palette && !ui.get().confirm && !ui.get().settings) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, ui]);
  return <div className="mo-side-scrim" data-narrow={props.narrow || undefined} onClick={close} />;
}

function FocusExit(): ReactElement {
  const { ui } = useServices();
  return (
    <button
      type="button"
      onClick={() => ui.update({ focusMode: false })}
      className="fixed top-2 right-2 z-30 flex h-7 items-center gap-1.5 rounded-floating border border-line bg-elevated px-2 text-small text-muted shadow-floating hover:text-fg"
    >
      <Minimize2 size={13} /> Sair do modo foco
    </button>
  );
}
