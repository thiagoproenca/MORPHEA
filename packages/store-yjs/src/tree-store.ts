import type { NodeId, NodeKind, TreeNode, TreeStore } from "@morphea/core";
import * as Y from "yjs";

/** Nome do mapa de nós dentro de `space.yjs`. */
export const NODES_KEY = "nodes";

type Field = keyof TreeNode;
type NodeMap = Y.Map<unknown>;

const KINDS: ReadonlySet<string> = new Set<NodeKind>(["project", "folder", "document"]);
const OPTIONAL_FIELDS = ["docType", "role", "trashedAt"] as const satisfies readonly Field[];

/**
 * `TreeStore` sobre um `Y.Doc` (o `space.yjs`).
 *
 * Cada nó é um `Y.Map` próprio, com um campo por chave, e não um objeto
 * inteiro. Com sincronização, o Yjs resolve conflitos campo a campo: se um
 * computador renomeia uma pasta e outro a move, as duas mudanças sobrevivem.
 * Pelo mesmo motivo, `set` só grava os campos que mudaram. Regravar um campo
 * com o mesmo valor criaria um conflito falso que poderia desfazer a mudança
 * feita no outro computador.
 *
 * Ciclos e órfãos que a fusão pode produzir são tratados pelo `resolveTree`
 * do core, como antes.
 */
export class YTreeStore implements TreeStore {
  private readonly nodes: Y.Map<NodeMap>;
  private _version = 0;

  constructor(
    private readonly doc: Y.Doc,
    /** Origem das transações locais, para distinguir de mudanças remotas. */
    private readonly origin: unknown = null,
  ) {
    this.nodes = doc.getMap<NodeMap>(NODES_KEY);
    // Mudanças vindas de fora (carregamento, outro computador) também invalidam caches.
    this.nodes.observeDeep(() => {
      this._version++;
    });
  }

  get version(): number {
    return this._version;
  }

  get(id: NodeId): TreeNode | undefined {
    const map = this.nodes.get(id);
    return map ? readNode(id, map) : undefined;
  }

  set(node: TreeNode): void {
    this.transact(() => {
      let map = this.nodes.get(node.id);
      if (!map) {
        map = new Y.Map<unknown>();
        this.nodes.set(node.id, map);
      }
      const record = node as unknown as Record<string, unknown>;
      for (const [key, value] of Object.entries(record)) {
        if (key === "id" || value === undefined) continue;
        if (map.get(key) !== value) map.set(key, value);
      }
      for (const key of OPTIONAL_FIELDS) {
        if (record[key] === undefined && map.has(key)) map.delete(key);
      }
    });
    this._version++;
  }

  delete(id: NodeId): void {
    if (!this.nodes.has(id)) return;
    this.transact(() => this.nodes.delete(id));
    this._version++;
  }

  *values(): Iterable<TreeNode> {
    for (const [id, map] of this.nodes.entries()) {
      const node = readNode(id, map);
      if (node) yield node;
    }
  }

  transact(fn: () => void): void {
    this.doc.transact(fn, this.origin);
  }
}

/**
 * Lê um nó guardado. Um nó malformado (arquivo antigo ou corrompido) é
 * ignorado em vez de derrubar o Space inteiro; os dados continuam no arquivo.
 */
function readNode(id: string, map: unknown): TreeNode | undefined {
  if (!(map instanceof Y.Map)) return undefined;
  const kind = map.get("kind");
  const name = map.get("name");
  const parentId = map.get("parentId");
  const order = map.get("order");
  const createdAt = map.get("createdAt");
  const updatedAt = map.get("updatedAt");
  const movedAt = map.get("movedAt");
  if (
    typeof kind !== "string" ||
    !KINDS.has(kind) ||
    typeof name !== "string" ||
    !(parentId === null || typeof parentId === "string") ||
    typeof order !== "string" ||
    typeof createdAt !== "number" ||
    typeof updatedAt !== "number" ||
    typeof movedAt !== "number"
  ) {
    return undefined;
  }
  const node: TreeNode = { id, kind: kind as NodeKind, name, parentId, order, createdAt, updatedAt, movedAt };
  const docType = map.get("docType");
  if (typeof docType === "string") node.docType = docType;
  if (map.get("role") === "note") node.role = "note";
  const trashedAt = map.get("trashedAt");
  if (typeof trashedAt === "number") node.trashedAt = trashedAt;
  return node;
}
