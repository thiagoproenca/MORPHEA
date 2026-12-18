import { formatKeybinding } from "@morphea/plugin-api";
import { Check, CircleAlert, LoaderCircle, PanelLeft, PanelRight, Search, Settings2 } from "lucide-react";
import { useCallback, useSyncExternalStore, type ReactElement } from "react";
import { ToolbarButton } from "../explorer/Explorer";
import { useSaveState, useServices, useUi } from "./services";

/** Task Bar: recolher painel, busca que abre a paleta e Extra Tools (wireframe 1.1). */
export function TaskBar(): ReactElement {
  const { ui, isMac, host, keybindings } = useServices();
  const sidebarVisible = useUi((s) => s.sidebarVisible);
  const rightVisible = useUi((s) => s.rightVisible);
  const quickOpen = keybindings().keybindingFor("workbench.quickOpen");
  return (
    <header className="flex h-bar shrink-0 items-center gap-1 border-b border-line bg-frame px-2">
      <ToolbarButton label="Mostrar ou ocultar o painel de Projetos" active={sidebarVisible} onClick={() => void host.executeCommand("workbench.toggleSidebar")}>
        <PanelLeft size={16} strokeWidth={1.75} />
      </ToolbarButton>
      <div className="flex min-w-0 flex-1 justify-center px-2">
        <button
          type="button"
          onClick={() => ui.update({ palette: { mode: "files", query: "" } })}
          className="flex h-6 w-[min(480px,100%)] items-center gap-2 rounded-control border border-line bg-panel px-2 text-faint hover:border-line-strong hover:text-muted"
        >
          <Search size={14} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate text-left text-small">Buscar documento ou executar comando</span>
          {quickOpen && <kbd className="shrink-0 font-ui text-small">{formatKeybinding(quickOpen, isMac)}</kbd>}
        </button>
      </div>
      <ToolbarButton label="Mostrar ou ocultar o painel direito" active={rightVisible} onClick={() => void host.executeCommand("workbench.toggleRightPanel")}>
        <PanelRight size={16} strokeWidth={1.75} />
      </ToolbarButton>
      <ToolbarButton label="Configurações" onClick={() => ui.update({ palette: { mode: "commands", query: "Preferências: " } })}>
        <Settings2 size={16} strokeWidth={1.75} />
      </ToolbarButton>
    </header>
  );
}

/** Information Bar: Space ativo, estado de salvamento e o tipo do documento aberto. */
export function InformationBar(): ReactElement {
  const services = useServices();
  const { session, host, dock } = services;
  const save = useSaveState();
  const subscribe = useCallback(
    (onChange: () => void) => {
      const api = dock.api;
      const a = api?.onDidActivePanelChange(onChange);
      const b = api?.onDidRemovePanel(onChange);
      return () => {
        a?.dispose();
        b?.dispose();
      };
    },
    [dock.api],
  );
  const activeType = useSyncExternalStore(subscribe, () => services.workspace.activeEditor()?.docType ?? null);
  const typeTitle = activeType ? (host.documentTypes.get(activeType)?.title ?? activeType) : null;

  return (
    <footer className="flex h-bar shrink-0 items-center gap-4 border-t border-line bg-frame px-3 text-small text-muted">
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="h-2 w-2 shrink-0 rounded-full bg-space" />
        <span className="truncate font-medium text-fg">{session.name}</span>
      </span>
      <span className="flex items-center gap-1.5" role="status" aria-live="polite" title={save === "error" ? String(session.saveError ?? "") : undefined}>
        {save === "saved" && (
          <>
            <Check size={13} /> Salvo
          </>
        )}
        {(save === "pending" || save === "saving") && (
          <>
            <LoaderCircle size={13} className="animate-spin" /> Salvando
          </>
        )}
        {save === "error" && (
          <span className="flex items-center gap-1.5 text-danger">
            <CircleAlert size={13} /> Erro ao salvar; tentando de novo
          </span>
        )}
      </span>
      <span className="ml-auto">{typeTitle}</span>
    </footer>
  );
}
