import type { Settings } from "@morphea/core";
import type { ActiveEditor, PluginHost, Workspace } from "@morphea/plugin-api";
import type { DockviewApi } from "dockview-react";
import { Minimize2 } from "lucide-react";
import { createRoot } from "react-dom/client";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import type { AppearanceController } from "../appearance";
import { EditorArea, openDocumentIn, type DocumentPanelParams } from "../editors/EditorArea";
import { Explorer } from "../explorer/Explorer";
import { Backlinks } from "../knowledge/Backlinks";
import { followLink } from "../knowledge/follow";
import { LinkIndex } from "../knowledge/link-index";
import { documentSummaries, resolveLink } from "../knowledge/links";
import { Trash } from "../trash/Trash";
import type { SpaceSession } from "../session";
import { InformationBar, TaskBar } from "./Bars";
import { CommandPalette } from "./CommandPalette";
import { registerWorkbenchCommands } from "./commands";
import { installKeyboard } from "./keyboard";
import { ConfirmDialog, Toasts } from "./Overlays";
import { ServicesProvider, useServices, useUi, type WorkbenchServices } from "./services";
import { LeftSidebar, RightSidebar } from "./Sidebar";
import { UiStore } from "./store";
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
    const links = new LinkIndex(session, host);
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
      onDocumentsChange: (listener) => session.tree.events.on("tree.changed", () => listener()),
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
      dock: dockRef.current,
      keybindings: () => host.keybindings(overrides),
      openDocument: (id, options) => openDocumentIn(s, id, options),
      switchSpace: props.onSwitchSpace,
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
      installKeyboard(services),
      () => services.links.dispose(),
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
    services.ui.update({ activeDoc: docOf(dockApi.activePanel) });
    const d = dockApi.onDidActivePanelChange(() => services.ui.update({ activeDoc: docOf(dockApi.activePanel) }));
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
        sidebar: { visible: s.sidebarVisible, width: s.sidebarWidth },
        rightVisible: s.rightVisible,
        expanded: [...s.expanded],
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
        const narrow = window.innerWidth < 900;
        services.ui.update({
          sidebarVisible: narrow ? false : file.sidebar.visible,
          sidebarWidth: file.sidebar.width,
          rightVisible: file.rightVisible,
          expanded: new Set(file.expanded.filter((id) => session.tree.get(id))),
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
  const sidebarVisible = useUi((s) => s.sidebarVisible);
  const rightVisible = useUi((s) => s.rightVisible);
  const focusMode = useUi((s) => s.focusMode);
  return (
    <div className="mo-workbench flex h-full flex-col bg-frame font-ui text-ui text-fg" data-focus-mode={focusMode || undefined}>
      {!focusMode && <TaskBar />}
      <div className="relative flex min-h-0 flex-1">
        {!focusMode && sidebarVisible && <LeftSidebar />}
        {!focusMode && sidebarVisible && <SidebarScrim />}
        <main className="min-w-0 flex-1" aria-label="Editores">
          <EditorArea onReady={onDockReady} />
        </main>
        {!focusMode && rightVisible && <RightSidebar />}
      </div>
      {!focusMode && <InformationBar />}
      {focusMode && <FocusExit />}
      <CommandPalette />
      <ConfirmDialog />
      <Welcome />
      <Toasts />
    </div>
  );
}

/** Em tela estreita o painel é uma gaveta; tocar fora fecha. */
function SidebarScrim(): ReactElement {
  const { ui } = useServices();
  return <div className="mo-sidebar-scrim" onClick={() => ui.update({ sidebarVisible: false })} />;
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
