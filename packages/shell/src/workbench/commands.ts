import { placeViews, readLayout, resetLayout, type Unsubscribe } from "@morphea/core";
import { showView } from "./Sidebar";
import { defaultDocumentType, MARKDOWN_VIEW_TYPES, NOTE_DOCUMENT_TYPE } from "./doc-types";
import type { CommandDefinition } from "@morphea/plugin-api";
import { toggleMarkdownView, type DocumentPanelParams } from "../editors/EditorArea";
import { exportSpaceToFile } from "../export/run";
import { canImport, pickAndImport } from "../assets/import";
import type { WorkbenchServices } from "./services";

/**
 * Comandos do próprio shell. Tudo o que o mouse faz tem comando (Princípios:
 * teclado primeiro), com os atalhos da especificação (Interface > Atalhos).
 */
export function registerWorkbenchCommands(services: WorkbenchServices): Unsubscribe {
  const { ui, host, settings, session } = services;
  const hasEditor = () => (services.dock.api?.panels.length ?? 0) > 0;
  const commands: CommandDefinition[] = [
    {
      id: "workbench.quickOpen",
      title: "Abrir documento rápido",
      category: "Geral",
      icon: "search",
      keybinding: "Mod+P",
      run: () => ui.update({ palette: { mode: "files", query: "" } }),
    },
    {
      id: "workbench.gotoHeading",
      title: "Ir para um título em qualquer documento",
      category: "Geral",
      icon: "hash",
      run: () => ui.update({ palette: { mode: "files", query: "#" } }),
    },
    {
      id: "workbench.commandPalette",
      title: "Paleta de comandos",
      category: "Geral",
      icon: "command",
      keybinding: "Mod+Shift+P",
      run: () => ui.update({ palette: { mode: "commands", query: "" } }),
    },
    {
      id: "workbench.toggleSidebar",
      title: "Mostrar ou ocultar o painel de Projetos",
      category: "Exibir",
      icon: "panel-left",
      keybinding: "Mod+B",
      run: () => ui.update((s) => ({ sidebarVisible: !s.sidebarVisible })),
    },
    {
      id: "workbench.toggleRightPanel",
      title: "Mostrar ou ocultar o painel direito",
      category: "Exibir",
      icon: "panel-right",
      keybinding: "Mod+Alt+B",
      run: () => ui.update((s) => ({ rightVisible: !s.rightVisible })),
    },
    {
      id: "workbench.focusMode",
      title: "Modo foco",
      category: "Exibir",
      icon: "maximize-2",
      keybinding: "Mod+Alt+F",
      run: () => ui.update((s) => ({ focusMode: !s.focusMode })),
    },
    {
      id: "workbench.splitEditor",
      title: "Dividir editor",
      category: "Editor",
      icon: "columns-2",
      keybinding: "Mod+\\",
      isEnabled: hasEditor,
      run: () => {
        const docId = (services.dock.api?.activePanel?.params as DocumentPanelParams | undefined)?.docId;
        if (docId) services.openDocument(docId, { split: true });
      },
    },
    {
      id: "editor.toggleMarkdown",
      title: "Alternar visão Markdown",
      category: "Editor",
      icon: "code",
      keybinding: "Mod+Shift+M",
      isEnabled: () => {
        const docId = (services.dock.api?.activePanel?.params as DocumentPanelParams | undefined)?.docId;
        const node = docId ? session.tree.get(docId) : undefined;
        return node !== undefined && MARKDOWN_VIEW_TYPES.has(node.docType ?? "");
      },
      run: () => {
        const panel = services.dock.api?.activePanel;
        if (panel) toggleMarkdownView(services, panel.id);
      },
    },
    {
      id: "workbench.closeTab",
      title: "Fechar aba",
      category: "Editor",
      icon: "x",
      keybinding: "Mod+W",
      isEnabled: hasEditor,
      run: () => services.dock.api?.activePanel?.api.close(),
    },
    {
      id: "workbench.closeAllTabs",
      title: "Fechar todas as abas",
      category: "Editor",
      icon: "x",
      isEnabled: hasEditor,
      run: () => services.dock.api?.closeAllGroups(),
    },
    {
      id: "explorer.importFile",
      title: "Importar arquivo para o Space",
      category: "Explorador",
      icon: "file-up",
      isEnabled: () => canImport(host),
      run: () => {
        // Na pasta do documento aberto, como "Nova página" ao lado dele.
        const docId = (services.dock.api?.activePanel?.params as DocumentPanelParams | undefined)?.docId;
        const parent = docId ? (session.tree.resolved().parentOf.get(docId) ?? null) : null;
        pickAndImport(services, parent);
      },
    },
    {
      id: "explorer.newDocument",
      title: "Nova página",
      category: "Explorador",
      icon: "file-plus",
      keybinding: "Mod+N",
      isEnabled: () => host.documentTypes.all().length > 0,
      run: () => {
        const type = defaultDocumentType(host);
        if (!type) return;
        const node = session.tree.createDocument({ name: "Sem título", docType: type.id });
        services.openDocument(node.id);
      },
    },
    {
      id: "explorer.newNote",
      title: "Nova nota",
      category: "Explorador",
      icon: "file-pen-line",
      isEnabled: () => host.documentTypes.get(NOTE_DOCUMENT_TYPE) !== undefined,
      run: () => {
        const node = session.tree.createDocument({ name: "Sem título", docType: NOTE_DOCUMENT_TYPE });
        services.openDocument(node.id);
      },
    },
    {
      id: "explorer.newFolder",
      title: "Nova pasta",
      category: "Explorador",
      icon: "folder-plus",
      run: () => {
        session.tree.createStructure({ kind: "folder", name: "Nova pasta" });
        ui.update({ sidebarVisible: true });
      },
    },
    {
      id: "explorer.newProject",
      title: "Novo projeto",
      category: "Explorador",
      icon: "package-plus",
      run: () => {
        session.tree.createStructure({ kind: "project", name: "Novo projeto" });
        ui.update({ sidebarVisible: true });
      },
    },
    {
      id: "space.exportMarkdown",
      title: "Exportar Space em Markdown",
      category: "Space",
      icon: "download",
      run: () => exportSpaceToFile(services),
    },
    {
      id: "workbench.switchSpace",
      title: "Trocar de Space",
      category: "Space",
      icon: "chevrons-up-down",
      run: () => services.switchSpace(),
    },
    ...(["light", "dark", "system"] as const).map(
      (theme): CommandDefinition => ({
        id: `appearance.theme.${theme}`,
        title: `Tema ${theme === "light" ? "claro" : theme === "dark" ? "escuro" : "do sistema"}`,
        category: "Preferências",
        icon: theme === "light" ? "sun" : theme === "dark" ? "moon" : "monitor",
        run: () => settings.set("appearance.theme", theme, "user"),
      }),
    ),
    ...(["compact", "normal", "comfortable"] as const).map(
      (density): CommandDefinition => ({
        id: `appearance.density.${density}`,
        title: `Densidade ${density === "compact" ? "compacta" : density === "normal" ? "normal" : "confortável"}`,
        category: "Preferências",
        icon: "rows-3",
        run: () => settings.set("appearance.density", density, "user"),
      }),
    ),
    {
      id: "workbench.reopenPreview",
      title: "Fixar aba provisória",
      category: "Editor",
      icon: "pin",
      isEnabled: () => (services.dock.api?.activePanel?.params as DocumentPanelParams | undefined)?.preview === true,
      run: () => {
        const panel = services.dock.api?.activePanel;
        const params = panel?.params as DocumentPanelParams | undefined;
        if (panel && params) panel.api.updateParameters({ docId: params.docId, preview: false });
      },
    },
  ];
  commands.push(
    {
      id: "workbench.search",
      title: "Buscar no Space",
      category: "Geral",
      icon: "search",
      keybinding: "Mod+Shift+F",
      run: () => {
        const placed = placeViews(readLayout(settings), host.views.all());
        showView(services, placed.right.includes("workbench.search") ? "right" : "left", "workbench.search", false);
        ui.update((s) => ({ searchFocus: s.searchFocus + 1, palette: null }));
      },
    },
    {
      id: "workbench.layout",
      title: "Disposição da janela",
      category: "Preferências",
      icon: "layout-dashboard",
      run: () => ui.update({ settings: { section: "layout" }, palette: null }),
    },
    {
      id: "workbench.settings",
      title: "Abrir configurações",
      category: "Preferências",
      icon: "settings",
      keybinding: "Mod+,",
      run: () => ui.update((s) => ({ settings: { section: s.settings?.section ?? "appearance" }, palette: null })),
    },
    {
      id: "workbench.resetLayout",
      title: "Restaurar disposição padrão",
      category: "Preferências",
      icon: "rotate-ccw",
      run: () => resetLayout(settings),
    },
  );
  const stops = commands.map((c) => host.commands.register(c));

  // Um comando por vista ("Vista: Lixeira"): o caminho quando a barra de
  // vistas está oculta. Acompanha as vistas que plugins registram depois.
  const viewCommands = new Map<string, Unsubscribe>();
  const syncViewCommands = () => {
    const views = host.views.all();
    for (const [id, stop] of viewCommands) {
      if (!views.some((v) => v.id === id)) {
        stop();
        viewCommands.delete(id);
      }
    }
    for (const view of views) {
      if (viewCommands.has(view.id)) continue;
      viewCommands.set(
        view.id,
        host.commands.register({
          id: `workbench.view.${view.id}`,
          title: `Vista: ${view.title}`,
          category: "Exibir",
          icon: view.icon,
          run: () => {
            const placed = placeViews(readLayout(settings), host.views.all());
            showView(services, placed.right.includes(view.id) ? "right" : "left", view.id, false);
          },
        }),
      );
    }
  };
  syncViewCommands();
  const stopViews = host.views.events.on("changed", syncViewCommands);
  return () => {
    stops.forEach((s) => s());
    stopViews();
    for (const stop of viewCommands.values()) stop();
  };
}
