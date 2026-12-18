import { EventBus } from "../events";
import { ulid } from "../ids";
import { keyBetween } from "../order";
import { TreeError } from "./errors";
import { resolveTree, type Repair, type ResolvedTree } from "./resolve";
import type { TreeStore } from "./store";
import type { ContainerKind, NodeId, ParentId, TreeNode } from "./types";

export const MAX_NAME_LENGTH = 255;

export interface TreeEvents extends Record<string, unknown> {
  /** Algo mudou na árvore. `ids` lista os nós criados, alterados ou removidos. */
  "tree.changed": { ids: NodeId[] };
}

export interface SpaceTreeOptions {
  now?: () => number;
  newId?: () => string;
  events?: EventBus<TreeEvents>;
}

export interface CreateStructureInput {
  kind: ContainerKind;
  name: string;
  parentId?: ParentId;
}

export interface CreateDocumentInput {
  name: string;
  docType: string;
  parentId?: ParentId;
}

export interface MoveOptions {
  /** Posiciona antes deste irmão. Sem ele, vai para o fim. */
  beforeId?: NodeId;
}

export interface AttachNoteInput {
  /** Usa um documento existente como Nota associada. */
  documentId?: NodeId;
  /** Nome da nota nova, quando `documentId` não é informado. */
  name?: string;
  docType?: string;
}

function validateName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) throw new TreeError("invalid-name", "O nome não pode ficar vazio");
  if (trimmed.length > MAX_NAME_LENGTH) {
    throw new TreeError("invalid-name", `O nome passa de ${MAX_NAME_LENGTH} caracteres`);
  }
  return trimmed;
}

/**
 * Operações sobre a árvore de um Space. Toda leitura passa por `resolveTree`,
 * então quem usa esta classe sempre vê uma árvore válida.
 */
export class SpaceTree {
  readonly events: EventBus<TreeEvents>;
  private readonly now: () => number;
  private readonly newId: () => string;
  private cache: { version: number; tree: ResolvedTree } | null = null;

  constructor(
    private readonly store: TreeStore,
    options: SpaceTreeOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.newId = options.newId ?? ulid;
    this.events = options.events ?? new EventBus<TreeEvents>();
  }

  /** Árvore resolvida, em cache enquanto o armazenamento não muda. */
  resolved(): ResolvedTree {
    const version = this.store.version;
    if (this.cache?.version !== version) {
      this.cache = { version, tree: resolveTree(this.store.values()) };
    }
    return this.cache.tree;
  }

  get(id: NodeId): TreeNode | undefined {
    return this.resolved().nodes.get(id);
  }

  /** Filhos visíveis, já ordenados. A Nota associada não aparece aqui. */
  children(parentId: ParentId = null): readonly TreeNode[] {
    return this.resolved().childrenOf.get(parentId) ?? [];
  }

  parentOf(id: NodeId): ParentId {
    this.require(id);
    return this.resolved().parentOf.get(id) ?? null;
  }

  /** Do pai imediato até a raiz (sem incluir a raiz). */
  ancestors(id: NodeId): TreeNode[] {
    const out: TreeNode[] = [];
    let current = this.parentOf(id);
    while (current !== null) {
      out.push(this.require(current));
      current = this.parentOf(current);
    }
    return out;
  }

  /** Nota associada de uma estrutura (`null` = o Space). */
  noteOf(structureId: ParentId = null): TreeNode | undefined {
    const id = this.resolved().noteOf.get(structureId);
    return id === undefined ? undefined : this.get(id);
  }

  createStructure(input: CreateStructureInput): TreeNode {
    return this.insert({
      kind: input.kind,
      name: validateName(input.name),
      parentId: input.parentId ?? null,
    });
  }

  createDocument(input: CreateDocumentInput): TreeNode {
    return this.insert({
      kind: "document",
      name: validateName(input.name),
      parentId: input.parentId ?? null,
      docType: input.docType,
    });
  }

  rename(id: NodeId, name: string): TreeNode {
    const node = this.require(id);
    const updated = { ...node, name: validateName(name), updatedAt: this.now() };
    this.write([updated]);
    return updated;
  }

  move(id: NodeId, parentId: ParentId, options: MoveOptions = {}): TreeNode {
    const node = this.require(id);
    if (this.isNote(id)) {
      throw new TreeError("invalid-move", "A Nota associada se move junto com a sua estrutura");
    }
    this.requireContainer(parentId);
    if (parentId === id || (parentId !== null && this.ancestors(parentId).some((a) => a.id === id))) {
      throw new TreeError("invalid-move", "Não é possível mover um item para dentro dele mesmo");
    }
    const siblings = this.children(parentId).filter((s) => s.id !== id);
    const order = this.orderFor(siblings, options.beforeId);
    const time = this.now();
    const updated = { ...node, parentId, order, updatedAt: time, movedAt: time };
    this.write([updated]);
    return updated;
  }

  /**
   * Remove o item e tudo dentro dele, inclusive Notas associadas.
   * Retorna os ids removidos, para a interface pedir confirmação antes.
   */
  remove(id: NodeId): NodeId[] {
    this.require(id);
    const removed = this.subtreeIds(id);
    this.store.transact(() => {
      for (const target of removed) this.store.delete(target);
    });
    this.events.emit("tree.changed", { ids: removed });
    return removed;
  }

  /** Ids que `remove(id)` apagaria, para mostrar na confirmação. */
  subtreeIds(id: NodeId): NodeId[] {
    const tree = this.resolved();
    const out: NodeId[] = [];
    const visit = (current: NodeId): void => {
      out.push(current);
      const note = tree.noteOf.get(current);
      if (note !== undefined) out.push(note);
      for (const child of tree.childrenOf.get(current) ?? []) visit(child.id);
    };
    visit(id);
    return out;
  }

  /** Associa uma Nota a uma estrutura (ou ao Space, com `null`). */
  attachNote(structureId: ParentId, input: AttachNoteInput = {}): TreeNode {
    this.requireContainer(structureId);
    if (this.noteOf(structureId)) {
      throw new TreeError("note-exists", "Esta estrutura já tem uma Nota associada");
    }
    if (input.documentId !== undefined) {
      const doc = this.require(input.documentId);
      if (doc.kind !== "document") {
        throw new TreeError("invalid-note", "Só um documento pode ser Nota associada");
      }
      const time = this.now();
      const updated: TreeNode = {
        ...doc,
        role: "note",
        parentId: structureId,
        updatedAt: time,
        movedAt: time,
      };
      this.write([updated]);
      return updated;
    }
    const name = input.name ?? this.defaultNoteName(structureId);
    return this.insert({
      kind: "document",
      name: validateName(name),
      parentId: structureId,
      docType: input.docType ?? "note",
      role: "note",
    });
  }

  /** Desassocia a Nota: ela vira um documento comum, no fim da mesma pasta. */
  detachNote(structureId: ParentId): TreeNode {
    const note = this.noteOf(structureId);
    if (!note) throw new TreeError("no-note", "Esta estrutura não tem Nota associada");
    const order = this.orderFor(this.children(structureId), undefined);
    const { role: _role, ...rest } = note;
    const updated: TreeNode = { ...rest, order, updatedAt: this.now() };
    this.write([updated]);
    return updated;
  }

  /** Reparos que a leitura aplicou, ainda não gravados. */
  pendingRepairs(): readonly Repair[] {
    return this.resolved().repairs;
  }

  /**
   * Grava os reparos para que o estado guardado convirja para a árvore lida.
   * Chamar depois de receber mudanças de outro computador.
   */
  repair(): Repair[] {
    const repairs = [...this.pendingRepairs()];
    if (repairs.length === 0) return repairs;
    const time = this.now();
    const changed: TreeNode[] = [];
    for (const r of repairs) {
      const current = this.store.get(r.id);
      if (!current) continue;
      const next: TreeNode = { ...current, updatedAt: time };
      if (r.parentId !== undefined) next.parentId = r.parentId;
      if (r.clearRole) delete next.role;
      changed.push(next);
    }
    this.write(changed);
    return repairs;
  }

  private insert(fields: {
    kind: TreeNode["kind"];
    name: string;
    parentId: ParentId;
    docType?: string;
    role?: "note";
  }): TreeNode {
    this.requireContainer(fields.parentId);
    const time = this.now();
    const node: TreeNode = {
      id: this.newId(),
      kind: fields.kind,
      name: fields.name,
      parentId: fields.parentId,
      order: this.orderFor(this.children(fields.parentId), undefined),
      createdAt: time,
      updatedAt: time,
      movedAt: time,
    };
    if (fields.docType !== undefined) node.docType = fields.docType;
    if (fields.role !== undefined) node.role = fields.role;
    this.write([node]);
    return node;
  }

  private write(nodes: TreeNode[]): void {
    this.store.transact(() => {
      for (const node of nodes) this.store.set(node);
    });
    this.events.emit("tree.changed", { ids: nodes.map((n) => n.id) });
  }

  private orderFor(siblings: readonly TreeNode[], beforeId: NodeId | undefined): string {
    if (beforeId === undefined) {
      const last = siblings.at(-1);
      return keyBetween(last?.order ?? null, null);
    }
    const index = siblings.findIndex((s) => s.id === beforeId);
    if (index < 0) throw new TreeError("invalid-move", "O item de referência não está nesta pasta");
    const after = siblings[index] as TreeNode;
    const before = index > 0 ? (siblings[index - 1] as TreeNode) : null;
    // Chaves iguais (raro, vindas de outro computador): a nova vai antes.
    if (before && before.order >= after.order) return keyBetween(null, after.order);
    return keyBetween(before?.order ?? null, after.order);
  }

  private isNote(id: NodeId): boolean {
    for (const noteId of this.resolved().noteOf.values()) if (noteId === id) return true;
    return false;
  }

  private require(id: NodeId): TreeNode {
    const node = this.get(id);
    if (!node) throw new TreeError("not-found", `Item não encontrado: ${id}`);
    return node;
  }

  private requireContainer(parentId: ParentId): void {
    if (parentId === null) return;
    const parent = this.require(parentId);
    if (parent.kind === "document") {
      throw new TreeError("invalid-parent", "Documentos não podem conter outros itens");
    }
  }

  private defaultNoteName(structureId: ParentId): string {
    return structureId === null ? "Início" : this.require(structureId).name;
  }
}
