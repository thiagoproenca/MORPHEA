import type { NodeId, ParentId } from "@morphea/core";
import type { DocumentTypeDefinition, PluginHost } from "@morphea/plugin-api";
import type { WorkbenchServices } from "../workbench/services";

/** Quão bem um padrão ("application/pdf", "image/*", "*\/*") aceita um tipo MIME. */
function score(pattern: string, mime: string): number {
  if (pattern === mime) return 3;
  if (pattern.endsWith("/*") && pattern !== "*/*" && mime.startsWith(pattern.slice(0, -1))) return 2;
  if (pattern === "*/*" || pattern === "*") return 1;
  return 0;
}

/** O tipo de documento que guarda arquivos deste tipo: o mais específico ganha (ADR-040). */
export function importerFor(host: PluginHost, mime: string): DocumentTypeDefinition | undefined {
  let best: { type: DocumentTypeDefinition; score: number } | undefined;
  for (const type of host.documentTypes.all()) {
    const value = Math.max(0, ...(type.importFile?.accepts ?? []).map((p) => score(p, mime)));
    if (value > 0 && (!best || value > best.score)) best = { type, score: value };
  }
  return best?.type;
}

/** Tipos que a pessoa cria do zero ("Nova página"); os de arquivo vêm por importação. */
export function creatableTypes(host: PluginHost): DocumentTypeDefinition[] {
  return host.documentTypes.all().filter((t) => !t.importFile);
}

export function canImport(host: PluginHost): boolean {
  return host.documentTypes.all().some((t) => t.importFile);
}

/**
 * Coloca arquivos do computador no Space (ADR-040): cada um vira anexo e um
 * item do Explorador, com o nome do arquivo. Um que falha (grande demais)
 * avisa e não impede os outros.
 */
export async function importFiles(services: WorkbenchServices, files: readonly File[], parent: ParentId): Promise<NodeId[]> {
  const { session, host, ui } = services;
  const created: NodeId[] = [];
  const failed: string[] = [];
  for (const file of files) {
    const mime = file.type || "application/octet-stream";
    const type = importerFor(host, mime);
    if (!type?.importFile) {
      failed.push(`${file.name}: nenhum tipo de documento aceita este arquivo`);
      continue;
    }
    try {
      const ref = await services.assets.upload(file);
      const node = session.tree.createDocument({ name: file.name || "arquivo", docType: type.id, parentId: parent });
      const handle = await session.openDocument(node.id);
      try {
        type.importFile.write(handle.doc, { ref, name: file.name, mime, size: file.size });
      } finally {
        await handle.release();
      }
      created.push(node.id);
    } catch (error) {
      failed.push(error instanceof Error ? error.message : `${file.name}: não foi possível importar`);
    }
  }
  if (failed.length > 0) ui.toast(failed.slice(0, 3).join(" · ") + (failed.length > 3 ? " …" : ""), "error");
  return created;
}

/** Abre a escolha de arquivos do sistema e importa os escolhidos. */
export function pickAndImport(services: WorkbenchServices, parent: ParentId): void {
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.style.display = "none";
  input.addEventListener("change", () => {
    const files = [...(input.files ?? [])];
    input.remove();
    if (files.length === 0) return;
    void importFiles(services, files, parent).then((ids) => {
      const [first] = ids;
      if (ids.length === 1 && first) services.openDocument(first);
    });
  });
  document.body.append(input);
  input.click();
}
