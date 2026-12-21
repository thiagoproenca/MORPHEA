import { aliasesOf, type NodeId, type ResolvedTree, type TreeNode } from "@morphea/core";
import type { DocumentSummary, LinkRef, ResolvedLink } from "@morphea/plugin-api";

/** Nomes comparados sem diferença de maiúsculas e de espaços nas pontas. */
export function normalizeName(name: string): string {
  return name.normalize("NFC").trim().toLocaleLowerCase("pt-BR");
}

/** "Banco de Dados › Provas", ou vazio na raiz. */
export function pathOf(tree: ResolvedTree, id: NodeId): string {
  const names: string[] = [];
  let parent = tree.parentOf.get(id) ?? null;
  while (parent !== null) {
    names.unshift(tree.nodes.get(parent)?.name ?? "");
    parent = tree.parentOf.get(parent) ?? null;
  }
  return names.join(" › ");
}

/** Documentos fora da lixeira, em ordem de caminho e nome. */
export function documentSummaries(tree: ResolvedTree): DocumentSummary[] {
  const out: DocumentSummary[] = [];
  for (const node of tree.nodes.values()) {
    if (node.kind !== "document" || tree.trashed.has(node.id)) continue;
    const aliases = documentAliases(tree, node.id);
    out.push({
      id: node.id,
      name: node.name,
      docType: node.docType ?? "",
      path: pathOf(tree, node.id),
      ...(aliases.length ? { aliases } : {}),
    });
  }
  const collator = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });
  return out.sort((a, b) => collator.compare(a.path, b.path) || collator.compare(a.name, b.name));
}

/**
 * Apelidos de um documento (ADR-047). Na página de um projeto ou pasta, as
 * propriedades moram na estrutura (ADR-030), então os apelidos também.
 */
export function documentAliases(tree: ResolvedTree, id: NodeId): string[] {
  return aliasesOf(documentProperties(tree, id));
}

/**
 * Propriedades de um documento como o painel as mostra: na página de um
 * projeto ou pasta, as da estrutura (ADR-030).
 */
export function documentProperties(tree: ResolvedTree, id: NodeId): TreeNode["properties"] {
  const node = tree.nodes.get(id);
  if (!node) return undefined;
  const parent = node.role === "note" ? (tree.parentOf.get(id) ?? null) : null;
  return (parent ? tree.nodes.get(parent) : node)?.properties;
}

function byCreation(a: TreeNode, b: TreeNode): number {
  return a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1);
}

/**
 * Situação de um link (ADR-028). Com `target`, vale o documento daquele ID,
 * mesmo renomeado ou na lixeira. Sem `target`, ou com um alvo apagado de vez,
 * vale o nome: primeiro um documento fora da lixeira, depois um com esse
 * apelido (`aliases`, ADR-047), depois um na lixeira.
 */
export function resolveLink(tree: ResolvedTree, link: LinkRef): ResolvedLink {
  if (link.target) {
    const node = tree.nodes.get(link.target);
    if (node && node.kind === "document") {
      return { status: tree.trashed.has(node.id) ? "trashed" : "ok", id: node.id, name: node.name };
    }
  }
  const wanted = normalizeName(link.name);
  if (wanted === "") return { status: "missing", name: link.name };
  const live: TreeNode[] = [];
  const trashed: TreeNode[] = [];
  const aliased: TreeNode[] = [];
  for (const node of tree.nodes.values()) {
    if (node.kind !== "document") continue;
    if (normalizeName(node.name) === wanted) (tree.trashed.has(node.id) ? trashed : live).push(node);
    else if (!tree.trashed.has(node.id) && documentAliases(tree, node.id).some((a) => normalizeName(a) === wanted)) {
      aliased.push(node);
    }
  }
  const found = live.sort(byCreation)[0] ?? aliased.sort(byCreation)[0];
  if (found) return { status: "ok", id: found.id, name: found.name };
  const inTrash = trashed.sort(byCreation)[0];
  if (inTrash) return { status: "trashed", id: inTrash.id, name: inTrash.name };
  return { status: "missing", name: link.name };
}
