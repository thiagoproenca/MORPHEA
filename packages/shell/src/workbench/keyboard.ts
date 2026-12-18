import { keybindingFromEvent, type KeybindingTable } from "@morphea/plugin-api";
import type { WorkbenchServices } from "./services";

/**
 * Atalhos globais. Atalhos sem modificador (ferramentas de uma tecla) não
 * passam por aqui: ficam com o documento em foco, para não disputar com a digitação.
 */
export function installKeyboard(services: WorkbenchServices, target: Window = window): () => void {
  let table: KeybindingTable = services.keybindings();
  const rebuild = () => {
    table = services.keybindings();
  };
  const stopRegistry = services.host.commands.events.on("changed", rebuild);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    const key = keybindingFromEvent(event, services.isMac);
    if (!key) return;
    const hasModifier = event.ctrlKey || event.metaKey || event.altKey;
    if (!hasModifier && !/^F\d+$/.test(key)) return;
    const id = table.commandFor(key);
    if (!id) return;
    const command = services.host.commands.get(id);
    if (!command || !services.host.isCommandEnabled(command)) return;
    // Diálogos abertos (confirmação, boas-vindas) bloqueiam atalhos da janela.
    const ui = services.ui.get();
    if (ui.confirm) return;
    event.preventDefault();
    event.stopPropagation();
    void services.host.executeCommand(id);
  };

  target.addEventListener("keydown", onKeyDown, true);
  return () => {
    target.removeEventListener("keydown", onKeyDown, true);
    stopRegistry();
  };
}
