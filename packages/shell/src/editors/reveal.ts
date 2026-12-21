import type { WorkbenchServices } from "../workbench/services";

/** Quanto esperar o editor montar (a Página carrega o editor sob demanda). */
const WAIT_MS = 4000;

/**
 * Leva o cursor ao título de um documento aberto, para `[[Nome#Título]]`
 * (API 0.2.5). Espera o editor montar; sem o título, avisa e deixa o
 * documento aberto no topo, como o Obsidian.
 */
export async function revealHeading(services: WorkbenchServices, docId: string, heading: string): Promise<boolean> {
  const started = Date.now();
  for (;;) {
    const active = services.dock.api?.activePanel?.id;
    const entries = [...services.editors.entries()].filter(([, e]) => e.node.id === docId);
    const entry = entries.find(([panel]) => panel === active)?.[1] ?? entries[0]?.[1];
    if (entry) {
      const name = services.session.tree.get(docId)?.name ?? "";
      if (!entry.instance.reveal) {
        services.ui.toast(`“${name}” não tem como ir até um título`, "error");
        return false;
      }
      if (entry.instance.reveal(heading)) return true;
      // `^id`: um bloco (ADR-046), que pode ter sido apagado.
      services.ui.toast(
        heading.startsWith("^") ? `O bloco não existe mais em “${name}”` : `Não há o título “${heading}” em “${name}”`,
        "error",
      );
      return false;
    }
    if (Date.now() - started > WAIT_MS) return false;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
