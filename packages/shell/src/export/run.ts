import type { WorkbenchServices } from "../workbench/services";
import { exportSpace } from "./export";

let running = false;

/** Comando "Exportar Space em Markdown": gera o .zip e entrega pela plataforma. */
export async function exportSpaceToFile(services: WorkbenchServices): Promise<void> {
  if (running) return;
  running = true;
  const { session, host, ui } = services;
  try {
    // O que está sendo digitado entra na exportação.
    await session.flush();
    const result = await exportSpace(session, host, services.links.blockRefs());
    const saved = await services.saveFile(result.fileName, result.zip, "application/zip");
    if (!saved) return;
    const count = `${result.documents} ${result.documents === 1 ? "documento exportado" : "documentos exportados"}`;
    if (result.skipped.length === 0) ui.toast(`${count} em ${result.fileName}`);
    else
      ui.toast(
        `${count}. Ficaram de fora (sem exportador ou ilegíveis): ${result.skipped.slice(0, 5).join(", ")}${result.skipped.length > 5 ? "…" : ""}`,
        "error",
      );
  } catch (error) {
    ui.toast(error instanceof Error ? `Não foi possível exportar: ${error.message}` : "Não foi possível exportar", "error");
  } finally {
    running = false;
  }
}
