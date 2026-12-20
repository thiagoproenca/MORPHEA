import {
  isPropertyValue,
  sameValue,
  type NodeId,
  type NodeKind,
  type PropertyType,
  type PropertyValue,
  type TreeNode,
  type TreeStore,
  isValidCover,
  isValidIcon,
  DOCUMENT_FONTS,
  PROPERTY_VISIBILITIES,
  type PropertyVisibility,
  type DocumentFont,
} from "@morphea/core";
import * as Y from "yjs";

/** Nome do mapa de nós dentro de `space.yjs`. */
export const NODES_KEY = "nodes";

/** Tipo de cada propriedade, para o Space inteiro (ADR-030). */
export const PROPERTY_TYPES_KEY = "propertyTypes";
/** Visibilidade escolhida de cada propriedade (ADR-038); a padrão não é gravada. */
export const PROPERTY_VISIBILITY_KEY = "propertyVisibility";

/** Campo do nó com as propriedades: um `Y.Map` aninhado, gravado chave a chave. */
const PROPERTIES_FIELD = "properties";

const TYPES: ReadonlySet<string> = new Set<PropertyType>(["text", "date", "list", "tags", "link"]);

type Field = keyof TreeNode;
type NodeMap = Y.Map<unknown>;

const KINDS: ReadonlySet<string> = new Set<NodeKind>(["project", "folder", "document"]);
const OPTIONAL_FIELDS = [
  "docType",
  "role",
  "trashedAt",
  "icon",
  "editedAt",
  "fullWidth",
  "smallText",
  "font",
  "locked",
  "cover",
  "coverY",
] as const satisfies readonly Field[];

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
  private readonly types: Y.Map<unknown>;
  private readonly visibilities: Y.Map<unknown>;
  private _version = 0;

  constructor(
    private readonly doc: Y.Doc,
    /** Origem das transações locais, para distinguir de mudanças remotas. */
    private readonly origin: unknown = null,
  ) {
    this.nodes = doc.getMap<NodeMap>(NODES_KEY);
    this.types = doc.getMap<unknown>(PROPERTY_TYPES_KEY);
    this.types.observe(() => {
      this._version++;
    });
    this.visibilities = doc.getMap<unknown>(PROPERTY_VISIBILITY_KEY);
    this.visibilities.observe(() => {
      this._version++;
    });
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
        if (key === "id" || key === PROPERTIES_FIELD || value === undefined) continue;
        if (map.get(key) !== value) map.set(key, value);
      }
      for (const key of OPTIONAL_FIELDS) {
        if (record[key] === undefined && map.has(key)) map.delete(key);
      }
      writeProperties(map, node.properties);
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

  propertyTypes(): ReadonlyMap<string, PropertyType> {
    const out = new Map<string, PropertyType>();
    for (const [name, type] of this.types.entries()) {
      if (typeof type === "string" && TYPES.has(type)) out.set(name, type as PropertyType);
    }
    return out;
  }

  setPropertyType(name: string, type: PropertyType | null): void {
    this.transact(() => {
      if (type === null) this.types.delete(name);
      else if (this.types.get(name) !== type) this.types.set(name, type);
    });
    this._version++;
  }

  propertyVisibilities(): ReadonlyMap<string, PropertyVisibility> {
    const out = new Map<string, PropertyVisibility>();
    for (const [name, visibility] of this.visibilities.entries()) {
      if (typeof visibility === "string" && (PROPERTY_VISIBILITIES as readonly string[]).includes(visibility)) {
        out.set(name, visibility as PropertyVisibility);
      }
    }
    return out;
  }

  setPropertyVisibility(name: string, visibility: PropertyVisibility | null): void {
    this.transact(() => {
      if (visibility === null) this.visibilities.delete(name);
      else if (this.visibilities.get(name) !== visibility) this.visibilities.set(name, visibility);
    });
    this._version++;
  }
}

/**
 * Propriedades num `Y.Map` aninhado, uma chave por propriedade: com
 * sincronização, duas propriedades editadas em computadores diferentes
 * sobrevivem as duas. Só o que mudou é gravado.
 */
function writeProperties(map: NodeMap, properties: TreeNode["properties"]): void {
  const current = map.get(PROPERTIES_FIELD);
  if (!properties || Object.keys(properties).length === 0) {
    if (current !== undefined) map.delete(PROPERTIES_FIELD);
    return;
  }
  let props: Y.Map<unknown>;
  if (current instanceof Y.Map) props = current;
  else {
    props = new Y.Map<unknown>();
    map.set(PROPERTIES_FIELD, props);
  }
  for (const [name, value] of Object.entries(properties)) {
    if (!sameValue(props.get(name) as PropertyValue | undefined, value)) props.set(name, value);
  }
  for (const name of [...props.keys()]) if (!(name in properties)) props.delete(name);
}

function readProperties(map: NodeMap): TreeNode["properties"] {
  const props = map.get(PROPERTIES_FIELD);
  if (!(props instanceof Y.Map)) return undefined;
  const out: Record<string, PropertyValue> = {};
  for (const [name, value] of props.entries()) {
    // Valor fora do formato (arquivo de outra versão) fica no arquivo, fora da leitura.
    if (isPropertyValue(value)) out[name] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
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
  const icon = map.get("icon");
  if (typeof icon === "string" && isValidIcon(icon)) node.icon = icon;
  const editedAt = map.get("editedAt");
  if (typeof editedAt === "number") node.editedAt = editedAt;
  if (kind === "document") {
    if (map.get("fullWidth") === true) node.fullWidth = true;
    if (map.get("smallText") === true) node.smallText = true;
    if (map.get("locked") === true) node.locked = true;
    const cover = map.get("cover");
    if (typeof cover === "string" && isValidCover(cover)) node.cover = cover;
    const coverY = map.get("coverY");
    if (typeof coverY === "number" && coverY >= 0 && coverY <= 100) node.coverY = coverY;
    const font = map.get("font");
    if (typeof font === "string" && (DOCUMENT_FONTS as readonly string[]).includes(font)) node.font = font as DocumentFont;
  } else {
    // Projeto e pasta não têm ícone (ADR-038): um antigo fica no arquivo, fora da leitura.
    delete node.icon;
  }
  const properties = readProperties(map);
  if (properties) node.properties = properties;
  return node;
}
