import type { NodeId, ParentId, TreeNode } from "./types";

/**
 * Transforma os nós guardados numa árvore sempre válida.
 *
 * Com sincronização entre computadores, o estado guardado pode ficar
 * inconsistente: um computador move A para dentro de B enquanto outro move B
 * para dentro de A (ciclo), ou um move algo para uma pasta que o outro apagou
 * (órfão). O Yjs não resolve isso sozinho, então a árvore é sempre lida por
 * aqui. As regras são determinísticas: qualquer computador chega ao mesmo
 * resultado a partir do mesmo estado.
 *
 * Regras:
 * 1. Pai inexistente, pai que é documento ou nó que é seu próprio pai: o nó vai para a raiz.
 * 2. Ciclo: o nó do ciclo movido por último (maior movedAt; empate pelo maior id)
 *    vai para a raiz. Os demais ficam onde estão.
 * 3. Mais de uma Nota associada na mesma estrutura: vale a criada primeiro
 *    (menor createdAt; empate pelo menor id). As outras viram documentos comuns.
 *    Notas na lixeira não disputam o lugar.
 * 4. Lixeira (ADR-027): um item com `trashedAt` e tudo dentro dele ficam fora
 *    da árvore visível, mas continuam em `nodes`, com seu pai de antes, para
 *    poderem voltar.
 */

export type RepairReason = "orphan" | "invalid-parent" | "cycle" | "duplicate-note" | "note-without-structure";

export interface Repair {
  id: NodeId;
  reason: RepairReason;
  /** Novo pai efetivo, quando o reparo muda o pai. */
  parentId?: ParentId;
  /** true quando o reparo tira o papel de Nota associada. */
  clearRole?: boolean;
}

export interface ResolvedTree {
  readonly nodes: ReadonlyMap<NodeId, TreeNode>;
  /** Pai efetivo de cada nó, já sem ciclos nem órfãos. */
  readonly parentOf: ReadonlyMap<NodeId, ParentId>;
  /** Filhos visíveis de cada estrutura, ordenados. Exclui as Notas associadas. */
  readonly childrenOf: ReadonlyMap<ParentId, readonly TreeNode[]>;
  /** Nota associada de cada estrutura (null = o Space). */
  readonly noteOf: ReadonlyMap<ParentId, NodeId>;
  /** Itens na lixeira: os excluídos e tudo o que está dentro deles. */
  readonly trashed: ReadonlySet<NodeId>;
  /** Os itens excluídos (com `trashedAt`), do mais recente ao mais antigo. */
  readonly trash: readonly TreeNode[];
  readonly repairs: readonly Repair[];
}

function compareMoved(a: TreeNode, b: TreeNode): number {
  if (a.movedAt !== b.movedAt) return a.movedAt - b.movedAt;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function compareCreated(a: TreeNode, b: TreeNode): number {
  if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function compareOrder(a: TreeNode, b: TreeNode): number {
  if (a.order !== b.order) return a.order < b.order ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function resolveTree(input: Iterable<TreeNode>): ResolvedTree {
  const nodes = new Map<NodeId, TreeNode>();
  for (const node of input) nodes.set(node.id, node);

  const parentOf = new Map<NodeId, ParentId>();
  const repairs: Repair[] = [];

  // Regra 1: pais inválidos.
  for (const node of nodes.values()) {
    const parentId = node.parentId;
    if (parentId === null) {
      parentOf.set(node.id, null);
      continue;
    }
    const parent = nodes.get(parentId);
    if (!parent) {
      parentOf.set(node.id, null);
      repairs.push({ id: node.id, reason: "orphan", parentId: null });
    } else if (parent.kind === "document" || parentId === node.id) {
      parentOf.set(node.id, null);
      repairs.push({ id: node.id, reason: "invalid-parent", parentId: null });
    } else {
      parentOf.set(node.id, parentId);
    }
  }

  // Regra 2: ciclos. Cada nó é visitado uma vez; "done" marca caminhos já validados.
  const done = new Set<NodeId>();
  const ids = [...nodes.keys()].sort();
  for (const start of ids) {
    if (done.has(start)) continue;
    const path: NodeId[] = [];
    const onPath = new Set<NodeId>();
    let current: ParentId = start;
    while (current !== null && !done.has(current)) {
      if (onPath.has(current)) {
        const cycle = path.slice(path.indexOf(current));
        const loser = cycle
          .map((id) => nodes.get(id) as TreeNode)
          .reduce((a, b) => (compareMoved(a, b) >= 0 ? a : b));
        parentOf.set(loser.id, null);
        repairs.push({ id: loser.id, reason: "cycle", parentId: null });
        break;
      }
      onPath.add(current);
      path.push(current);
      current = parentOf.get(current) ?? null;
    }
    for (const id of path) done.add(id);
  }

  // Regra 4: lixeira. Depois dos ciclos, para seguir os pais já corrigidos.
  const trashed = new Set<NodeId>();
  const inTrash = (id: NodeId): boolean => {
    const path: NodeId[] = [];
    let current: ParentId = id;
    let found = false;
    while (current !== null) {
      if (trashed.has(current) || nodes.get(current)?.trashedAt !== undefined) {
        found = true;
        break;
      }
      path.push(current);
      current = parentOf.get(current) ?? null;
    }
    if (found) for (const p of path) trashed.add(p);
    return found;
  };
  for (const id of nodes.keys()) if (inTrash(id)) trashed.add(id);
  const trash = [...nodes.values()]
    .filter((n) => n.trashedAt !== undefined)
    .sort((a, b) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0) || (a.id < b.id ? -1 : 1));

  // Regra 3: Notas associadas.
  const noteOf = new Map<ParentId, NodeId>();
  const notesByStructure = new Map<ParentId, TreeNode[]>();
  for (const node of nodes.values()) {
    if (node.role !== "note" || node.trashedAt !== undefined) continue;
    if (node.kind !== "document") {
      repairs.push({ id: node.id, reason: "note-without-structure", clearRole: true });
      continue;
    }
    const structure = parentOf.get(node.id) ?? null;
    const list = notesByStructure.get(structure) ?? [];
    list.push(node);
    notesByStructure.set(structure, list);
  }
  const demoted = new Set<NodeId>();
  for (const [structure, notes] of notesByStructure) {
    notes.sort(compareCreated);
    const [winner, ...rest] = notes;
    if (winner) noteOf.set(structure, winner.id);
    for (const note of rest) {
      demoted.add(note.id);
      repairs.push({ id: note.id, reason: "duplicate-note", clearRole: true });
    }
  }

  const noteIds = new Set(noteOf.values());
  const childrenOf = new Map<ParentId, TreeNode[]>();
  for (const node of nodes.values()) {
    if (noteIds.has(node.id) || node.trashedAt !== undefined) continue;
    const parent = parentOf.get(node.id) ?? null;
    const list = childrenOf.get(parent) ?? [];
    list.push(demoted.has(node.id) ? { ...node, role: undefined } : node);
    childrenOf.set(parent, list);
  }
  for (const list of childrenOf.values()) list.sort(compareOrder);

  return { nodes, parentOf, childrenOf, noteOf, trashed, trash, repairs };
}
