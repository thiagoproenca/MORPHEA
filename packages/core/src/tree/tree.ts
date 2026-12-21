import { EventBus } from "../events";
import { ulid } from "../ids";
import { keyBetween } from "../order";
import {
  defaultVisibility,
  isPropertyValue,
  isSystemProperty,
  MAX_PROPERTY_NAME_LENGTH,
  PROPERTY_VISIBILITIES,
  sameValue,
  standardPropertyType,
  typeOfValue,
  type PropertyType,
  type PropertyValue,
  type PropertyVisibility,
} from "../properties/types";
import { TreeError } from "./errors";
import { isValidCover, isValidIcon } from "./icon";
import { resolveTree, type Repair, type ResolvedTree } from "./resolve";
import type { TreeStore } from "./store";
import { DOCUMENT_FONTS, type ContainerKind, type DocumentDisplay, type NodeId, type ParentId, type TreeNode } from "./types";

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

/** Quanto tempo um item fica na lixeira antes de ser apagado de vez (ADR-027). */
export const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export interface AttachNoteInput {
  /** Usa um documento existente como Nota associada. */
  documentId?: NodeId;
  /** Nome da nota nova, quando `documentId` não é informado. */
  name?: string;
  docType?: string;
}

function validatePropertyName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) throw new TreeError("invalid-property", "O nome da propriedade não pode ficar vazio");
  if (trimmed.length > MAX_PROPERTY_NAME_LENGTH) {
    throw new TreeError("invalid-property", `O nome da propriedade passa de ${MAX_PROPERTY_NAME_LENGTH} caracteres`);
  }
  if (/[\n\r]/.test(trimmed)) throw new TreeError("invalid-property", "O nome da propriedade não pode ter quebra de linha");
  // "$" no começo é das propriedades do sistema, como "$created" (ADR-038).
  if (trimmed.startsWith("$")) throw new TreeError("invalid-property", "O nome da propriedade não pode começar com $");
  return trimmed;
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
    const time = this.now();
    const updated = { ...node, name: validateName(name), updatedAt: time, editedAt: time };
    this.write([updated]);
    return updated;
  }

  /** Troca o ícone do item; `null` volta ao ícone do tipo (ADR-038). */
  setIcon(id: NodeId, icon: string | null): TreeNode {
    const node = this.require(id);
    // O ícone padrão é o que mostra se o item é projeto ou pasta (ADR-038).
    if (node.kind !== "document") throw new TreeError("not-a-document", "Só documentos têm ícone");
    if (icon !== null && !isValidIcon(icon)) throw new TreeError("invalid-icon", "Ícone inválido");
    if ((node.icon ?? null) === icon) return node;
    const time = this.now();
    const updated: TreeNode = { ...node, updatedAt: time, editedAt: time };
    if (icon === null) delete updated.icon;
    else updated.icon = icon;
    this.write([updated]);
    return updated;
  }

  /**
   * O conteúdo do documento mudou (ADR-038). Chamado pelo armazenamento ao
   * gravar; a árvore só guarda a hora, não o conteúdo.
   */
  markEdited(id: NodeId, time: number = this.now()): void {
    const node = this.get(id);
    if (!node || (node.editedAt ?? 0) >= time) return;
    this.write([{ ...node, editedAt: time }]);
  }

  // ---- Propriedades (Metadados, ADR-030) ----

  /** Tipo de cada propriedade conhecida no Space. */
  propertyTypes(): ReadonlyMap<string, PropertyType> {
    return this.store.propertyTypes();
  }

  propertyType(name: string): PropertyType | undefined {
    const stored = this.store.propertyTypes().get(name);
    // Padrão em uso: o tipo dela, mesmo que outro tenha sido gravado antes (ADR-047).
    return stored && standardPropertyType(name) ? standardPropertyType(name) : stored;
  }

  /** Onde a propriedade aparece nos documentos do Space (ADR-038). */
  propertyVisibility(name: string): PropertyVisibility {
    return this.store.propertyVisibilities().get(name) ?? defaultVisibility(name);
  }

  setPropertyVisibility(name: string, visibility: PropertyVisibility): void {
    const valid = isSystemProperty(name) ? name : validatePropertyName(name);
    if (!PROPERTY_VISIBILITIES.includes(visibility)) throw new TreeError("invalid-property", "Visibilidade inválida");
    if (this.propertyVisibility(valid) === visibility) return;
    // A visibilidade padrão não é gravada: mudar o padrão depois vale para quem não escolheu.
    const stored = visibility === defaultVisibility(valid) ? null : visibility;
    this.store.transact(() => this.store.setPropertyVisibility(valid, stored));
    this.events.emit("tree.changed", { ids: [] });
  }

  /**
   * Capa do documento (ADR-040): `null` tira. `y` é a posição vertical da
   * imagem (0 a 100). Conta como edição, como trocar o ícone.
   */
  setCover(id: NodeId, cover: string | null, y?: number): TreeNode {
    const node = this.require(id);
    if (node.kind !== "document") throw new TreeError("not-a-document", "Só documentos têm capa");
    if (cover !== null && !isValidCover(cover)) throw new TreeError("invalid-display", "Capa inválida");
    const updated: TreeNode = { ...node };
    if (cover === null) {
      delete updated.cover;
      delete updated.coverY;
    } else {
      updated.cover = cover;
      if (y !== undefined) {
        if (!Number.isFinite(y)) throw new TreeError("invalid-display", "Posição da capa inválida");
        const clamped = Math.round(Math.min(100, Math.max(0, y)));
        if (clamped === 50) delete updated.coverY;
        else updated.coverY = clamped;
      }
    }
    if (updated.cover === node.cover && updated.coverY === node.coverY) return node;
    const time = this.now();
    updated.updatedAt = time;
    updated.editedAt = time;
    this.write([updated]);
    return updated;
  }

  /**
   * Visual e bloqueio de um documento (ADR-038). Não conta como edição: muda
   * como o documento aparece, não o que ele diz.
   */
  setDisplay(id: NodeId, display: DocumentDisplay): TreeNode {
    const node = this.require(id);
    if (node.kind !== "document") throw new TreeError("not-a-document", "Só documentos têm opções de visual");
    const updated: TreeNode = { ...node };
    const flag = (key: "fullWidth" | "smallText" | "locked", on: boolean | undefined) => {
      if (on === undefined) return;
      if (on) updated[key] = true;
      else delete updated[key];
    };
    flag("fullWidth", display.fullWidth);
    flag("smallText", display.smallText);
    flag("locked", display.locked);
    if (display.font !== undefined) {
      if (display.font === null) delete updated.font;
      else if (DOCUMENT_FONTS.includes(display.font)) updated.font = display.font;
      else throw new TreeError("invalid-display", "Fonte inválida");
    }
    const same =
      updated.fullWidth === node.fullWidth &&
      updated.smallText === node.smallText &&
      updated.locked === node.locked &&
      updated.font === node.font;
    if (same) return node;
    updated.updatedAt = this.now();
    this.write([updated]);
    return updated;
  }

  /**
   * Muda o tipo de uma propriedade para o Space inteiro. Os valores guardados
   * não são reescritos: cada um é lido como o tipo novo, e o que não converte
   * aparece como inválido no painel (ver `readAs`).
   */
  setPropertyType(name: string, type: PropertyType): void {
    const valid = validatePropertyName(name);
    // As padrão têm tipo fixo: o app as lê (ADR-047).
    const fixed = standardPropertyType(valid);
    if (fixed && fixed !== type) throw new TreeError("invalid-property", `O tipo de “${valid}” é fixo`);
    if (this.propertyType(valid) === type) return;
    this.store.transact(() => this.store.setPropertyType(valid, type));
    this.events.emit("tree.changed", { ids: this.nodesWithProperty(valid) });
  }

  /**
   * Define o valor de uma propriedade num item. Uma propriedade nova ganha o
   * tipo dado, ou o que o valor sugere; uma que já existe no Space mantém o
   * seu tipo.
   */
  setProperty(id: NodeId, name: string, value: PropertyValue, type?: PropertyType): TreeNode {
    const node = this.require(id);
    const valid = validatePropertyName(name);
    if (!isPropertyValue(value)) throw new TreeError("invalid-property", "Valor de propriedade inválido");
    const known = this.propertyType(valid);
    const fixed = standardPropertyType(valid);
    const current = node.properties?.[valid];
    if (known && current !== undefined && sameValue(current, value)) return node;
    const time = this.now();
    const updated: TreeNode = { ...node, properties: { ...node.properties, [valid]: value }, updatedAt: time, editedAt: time };
    this.store.transact(() => {
      // Uma padrão com outro tipo gravado (de antes de ser padrão) volta ao tipo dela.
      if (fixed && known !== fixed) this.store.setPropertyType(valid, fixed);
      else if (!known) this.store.setPropertyType(valid, type ?? typeOfValue(value));
      this.store.set(updated);
    });
    this.events.emit("tree.changed", { ids: [id] });
    return updated;
  }

  /** Tira uma propriedade de um item. O tipo continua conhecido no Space. */
  removeProperty(id: NodeId, name: string): TreeNode {
    const node = this.require(id);
    if (!node.properties || !(name in node.properties)) return node;
    const { [name]: _removed, ...rest } = node.properties;
    const time = this.now();
    const updated: TreeNode = { ...node, updatedAt: time, editedAt: time };
    if (Object.keys(rest).length > 0) updated.properties = rest;
    else delete updated.properties;
    this.write([updated]);
    return updated;
  }

  /**
   * Muda o nome de uma propriedade num item, levando o valor. Se o nome novo
   * ainda não existe no Space, ele herda o tipo do antigo.
   */
  renameProperty(id: NodeId, from: string, to: string): TreeNode {
    const node = this.require(id);
    const target = validatePropertyName(to);
    const value = node.properties?.[from];
    if (value === undefined || target === from) return node;
    if (node.properties && target in node.properties) {
      throw new TreeError("invalid-property", `Este item já tem a propriedade “${target}”`);
    }
    const { [from]: _old, ...rest } = node.properties ?? {};
    const time = this.now();
    const updated: TreeNode = { ...node, properties: { ...rest, [target]: value }, updatedAt: time, editedAt: time };
    const type = this.propertyType(from);
    this.store.transact(() => {
      if (!this.propertyType(target) && type) this.store.setPropertyType(target, type);
      this.store.set(updated);
    });
    this.events.emit("tree.changed", { ids: [id] });
    return updated;
  }

  /** Valores de texto já usados numa propriedade (para sugerir tags e listas). */
  propertyValues(name: string): string[] {
    const seen = new Set<string>();
    for (const node of this.store.values()) {
      const value = node.properties?.[name];
      if (typeof value === "string" && value.trim() !== "") seen.add(value.trim());
      else if (Array.isArray(value)) for (const v of value) if (v.trim() !== "") seen.add(v.trim());
    }
    return [...seen].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }

  private nodesWithProperty(name: string): NodeId[] {
    const ids: NodeId[] = [];
    for (const node of this.store.values()) if (node.properties && name in node.properties) ids.push(node.id);
    return ids;
  }

  move(id: NodeId, parentId: ParentId, options: MoveOptions = {}): TreeNode {
    const node = this.require(id);
    if (this.isTrashed(id)) throw new TreeError("trashed", "Restaure o item antes de movê-lo");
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

  /** O item está na lixeira, excluído ou dentro de algo excluído. */
  isTrashed(id: NodeId): boolean {
    return this.resolved().trashed.has(id);
  }

  /**
   * O item excluído que deixa `id` na lixeira: ele mesmo ou a pasta acima que
   * foi excluída. `undefined` se o item não está na lixeira.
   */
  trashRootOf(id: NodeId): TreeNode | undefined {
    const tree = this.resolved();
    if (!tree.trashed.has(id)) return undefined;
    let current: NodeId | null = id;
    while (current !== null) {
      const node = tree.nodes.get(current);
      if (node?.trashedAt !== undefined) return node;
      current = tree.parentOf.get(current) ?? null;
    }
    return undefined;
  }

  /** Itens excluídos, do mais recente ao mais antigo. */
  trash(): readonly TreeNode[] {
    return this.resolved().trash;
  }

  /**
   * Manda o item para a lixeira, com tudo o que está dentro dele (ADR-027).
   * Retorna os ids que saem da árvore visível.
   */
  moveToTrash(id: NodeId): NodeId[] {
    const node = this.require(id);
    if (this.isTrashed(id)) throw new TreeError("trashed", "O item já está na lixeira");
    const ids = this.subtreeIds(id).filter((i) => !this.isTrashed(i));
    const time = this.now();
    this.write([{ ...node, trashedAt: time, updatedAt: time }]);
    return ids;
  }

  /**
   * Tira o item da lixeira. Se a pasta dele também foi excluída, ela volta
   * junto. Uma Nota associada cujo lugar já foi ocupado volta como documento
   * comum, no fim da pasta.
   * Retorna os itens restaurados, do mais externo ao próprio item.
   */
  restore(id: NodeId): TreeNode[] {
    const node = this.require(id);
    if (node.trashedAt === undefined) {
      throw new TreeError("not-trashed", "Só um item excluído pode ser restaurado");
    }
    const tree = this.resolved();
    const chain: TreeNode[] = [node];
    let current = tree.parentOf.get(id) ?? null;
    while (current !== null) {
      const ancestor = this.require(current);
      if (ancestor.trashedAt !== undefined) chain.unshift(ancestor);
      current = tree.parentOf.get(current) ?? null;
    }
    const time = this.now();
    const restored = chain.map((n): TreeNode => {
      const { trashedAt: _trashedAt, ...rest } = n;
      const next: TreeNode = { ...rest, updatedAt: time };
      if (n.role === "note") {
        const structure = tree.parentOf.get(n.id) ?? null;
        const taken = tree.noteOf.get(structure);
        if (taken !== undefined && taken !== n.id) {
          delete next.role;
          next.order = this.orderFor(this.children(structure), undefined);
        }
      }
      return next;
    });
    this.write(restored);
    return restored;
  }

  /** Apaga de vez um item da lixeira e tudo dentro dele. Retorna os ids apagados. */
  purge(id: NodeId): NodeId[] {
    this.require(id);
    if (!this.isTrashed(id)) {
      throw new TreeError("not-trashed", "Só um item na lixeira pode ser apagado de vez");
    }
    return this.remove(id);
  }

  /** Apaga de vez tudo o que está na lixeira. */
  emptyTrash(): NodeId[] {
    return this.purgeWhere(() => true);
  }

  /** Apaga de vez o que está na lixeira há mais de `maxAgeMs`. */
  purgeExpired(maxAgeMs: number = TRASH_RETENTION_MS): NodeId[] {
    const limit = this.now() - maxAgeMs;
    return this.purgeWhere((n) => (n.trashedAt ?? Infinity) <= limit);
  }

  /**
   * Remove o item e tudo dentro dele, inclusive Notas associadas e itens
   * que já estavam na lixeira. Não passa pela lixeira.
   * Retorna os ids removidos.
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

  /**
   * O item e tudo o que está dentro dele, inclusive Notas associadas e
   * itens excluídos antes, que continuam presos à pasta de origem.
   */
  subtreeIds(id: NodeId): NodeId[] {
    const tree = this.resolved();
    const byParent = new Map<NodeId, NodeId[]>();
    for (const [child, parent] of tree.parentOf) {
      if (parent === null) continue;
      const list = byParent.get(parent) ?? [];
      list.push(child);
      byParent.set(parent, list);
    }
    const out: NodeId[] = [];
    const visit = (current: NodeId): void => {
      out.push(current);
      for (const child of byParent.get(current) ?? []) visit(child);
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
      if (this.isTrashed(doc.id)) throw new TreeError("trashed", "O documento está na lixeira");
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

  private purgeWhere(match: (node: TreeNode) => boolean): NodeId[] {
    const targets = this.trash().filter(match);
    if (targets.length === 0) return [];
    const removed = new Set<NodeId>();
    for (const t of targets) for (const id of this.subtreeIds(t.id)) removed.add(id);
    const ids = [...removed];
    this.store.transact(() => {
      for (const target of ids) this.store.delete(target);
    });
    this.events.emit("tree.changed", { ids });
    return ids;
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
    if (this.isTrashed(parentId)) throw new TreeError("trashed", "A pasta está na lixeira");
  }

  private defaultNoteName(structureId: ParentId): string {
    return structureId === null ? "Início" : this.require(structureId).name;
  }
}
