import { isLinkValue, TreeError, type NodeId, type TreeNode } from "@morphea/core";
import type { LinkRef } from "@morphea/plugin-api";
import { revealHeading } from "../editors/reveal";
import { defaultDocumentType } from "../workbench/doc-types";
import type { WorkbenchServices } from "../workbench/services";
import type { LinkIndex } from "./link-index";
import { resolveLink } from "./links";

/**
 * Segue um wikilink a partir do documento `from` (ADR-028):
 * - alvo existe: abre;
 * - alvo não existe: cria uma Página com o nome do link, na pasta da origem;
 * - alvo na lixeira: oferece restaurar; recusado, oferece criar uma nova,
 *   avisando que a da lixeira deixa de estar ligada a este link; depois
 *   pergunta se os outros links para a excluída também passam para a nova.
 * Retorna o ID a que o link deve apontar, ou null se a pessoa desistiu.
 */
export async function followLink(
  services: WorkbenchServices,
  index: LinkIndex,
  link: LinkRef,
  from: TreeNode,
): Promise<string | null> {
  const { session, ui } = services;
  // `[[#Título]]`: um título do próprio documento.
  if (link.heading && !link.target && !link.name) {
    void revealHeading(services, from.id, link.heading);
    return from.id;
  }
  const tree = session.tree.resolved();
  const resolved = resolveLink(tree, link);

  if (resolved.status === "ok" && resolved.id) {
    services.openDocument(resolved.id);
    if (link.heading) void revealHeading(services, resolved.id, link.heading);
    return resolved.id;
  }

  if (resolved.status === "missing") {
    const created = createPage(services, link.name || resolved.name, from);
    if (created) services.openDocument(created);
    return created;
  }

  const trashedId = resolved.id as NodeId;
  const restore = await ui.confirm({
    title: `“${resolved.name}” está na lixeira`,
    message: "Restaurar a página e abrir?",
    confirmLabel: "Restaurar",
    cancelLabel: "Não restaurar",
  });
  if (restore) {
    try {
      const root = session.tree.trashRootOf(trashedId)?.id ?? trashedId;
      const restored = session.tree.restore(root);
      const outer = restored[0];
      if (outer && outer.id !== trashedId) ui.toast(`“${outer.name}” também saiu da lixeira`);
      services.openDocument(trashedId);
      if (link.heading) void revealHeading(services, trashedId, link.heading);
      return trashedId;
    } catch (error) {
      ui.toast(error instanceof TreeError ? error.message : "Não foi possível restaurar", "error");
      return null;
    }
  }

  const create = await ui.confirm({
    title: `Criar uma página nova “${resolved.name}”?`,
    message: "A página que está na lixeira deixa de estar ligada a este link.",
    confirmLabel: "Criar",
  });
  if (!create) return null;
  const created = createPage(services, resolved.name, from);
  if (!created) return null;

  // Os outros links que guardam o ID da página excluída: este clique é um deles.
  const others = index.explicitLinksTo(trashedId).reduce((sum, b) => sum + b.count, 0) - 1;
  if (others > 0) {
    const all = await ui.confirm({
      title: others === 1 ? "Ligar também o outro link?" : `Ligar também os outros ${others} links?`,
      message: `${others === 1 ? "Outro link aponta" : `Outros ${others} links apontam`} para a “${resolved.name}” da lixeira. Eles podem passar para a página nova, ou continuar onde estão.`,
      confirmLabel: "Ligar todos",
      cancelLabel: "Só este",
    });
    if (all) await retargetAll(services, index, trashedId, created);
  }
  services.openDocument(created);
  return created;
}

function createPage(services: WorkbenchServices, name: string, from: TreeNode): string | null {
  const type = defaultDocumentType(services.host);
  if (!type) {
    services.ui.toast("Nenhum tipo de documento instalado", "error");
    return null;
  }
  const tree = services.session.tree;
  // Na pasta da origem; uma página associada cria dentro da sua estrutura.
  let parentId = tree.resolved().parentOf.get(from.id) ?? null;
  if (parentId !== null && tree.isTrashed(parentId)) parentId = null;
  try {
    return tree.createDocument({ name: name.trim() || "Sem título", docType: type.id, parentId }).id;
  } catch (error) {
    services.ui.toast(error instanceof TreeError ? error.message : "Não foi possível criar a página", "error");
    return null;
  }
}

async function retargetAll(services: WorkbenchServices, index: LinkIndex, from: NodeId, to: NodeId): Promise<void> {
  const { session, host } = services;
  let changed = 0;
  // Propriedades de link (Metadados) que guardam o ID da excluída.
  for (const node of session.tree.resolved().nodes.values()) {
    for (const [name, value] of Object.entries(node.properties ?? {})) {
      if (session.tree.propertyType(name) !== "link" || !isLinkValue(value) || value.target !== from) continue;
      session.tree.setProperty(node.id, name, { target: to, name: session.tree.get(to)?.name ?? value.name });
      changed++;
    }
  }
  for (const { source } of index.explicitLinksTo(from)) {
    const node = session.tree.get(source);
    const type = host.documentTypes.get(node?.docType ?? "");
    if (!node || !type?.retargetLinks) continue;
    const handle = await session.openDocument(source);
    try {
      changed += type.retargetLinks(handle.doc, from, to);
      index.indexDoc(source, handle.doc);
    } finally {
      await handle.release();
    }
  }
  if (changed > 0) services.ui.toast(`${changed} ${changed === 1 ? "link passou" : "links passaram"} para a página nova`);
}
