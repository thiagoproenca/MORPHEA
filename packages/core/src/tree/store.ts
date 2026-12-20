import type { PropertyType, PropertyVisibility } from "../properties/types";
import type { NodeId, TreeNode } from "./types";

/**
 * Onde os nós da árvore moram. O core não sabe se é memória, Yjs ou outra coisa
 * (ADR-010). O adaptador Yjs entra no passo 3 do M0 e implementa esta interface
 * sobre um Y.Map dentro de `space.yjs`.
 */
export interface TreeStore {
  get(id: NodeId): TreeNode | undefined;
  set(node: TreeNode): void;
  delete(id: NodeId): void;
  values(): Iterable<TreeNode>;
  /** Agrupa várias mudanças numa só transação (no Yjs, um único update). */
  transact(fn: () => void): void;
  /** Tipo de cada propriedade, para o Space inteiro (ADR-030). */
  propertyTypes(): ReadonlyMap<string, PropertyType>;
  /** Define ou apaga (`null`) o tipo de uma propriedade. */
  setPropertyType(name: string, type: PropertyType | null): void;
  /** Visibilidade escolhida de cada propriedade, para o Space inteiro (ADR-038). */
  propertyVisibilities(): ReadonlyMap<string, PropertyVisibility>;
  /** Define ou apaga (`null`, volta ao padrão) a visibilidade de uma propriedade. */
  setPropertyVisibility(name: string, visibility: PropertyVisibility | null): void;
  /** Muda sempre que o conteúdo muda; usado para cache. */
  readonly version: number;
}

/** Armazenamento em memória, para testes e para a demonstração web. */
export class MemoryTreeStore implements TreeStore {
  private readonly nodes = new Map<NodeId, TreeNode>();
  private readonly types = new Map<string, PropertyType>();
  private readonly visibilities = new Map<string, PropertyVisibility>();
  private _version = 0;

  get version(): number {
    return this._version;
  }

  get(id: NodeId): TreeNode | undefined {
    const node = this.nodes.get(id);
    return node ? { ...node } : undefined;
  }

  set(node: TreeNode): void {
    this.nodes.set(node.id, { ...node });
    this._version++;
  }

  delete(id: NodeId): void {
    if (this.nodes.delete(id)) this._version++;
  }

  *values(): Iterable<TreeNode> {
    for (const node of this.nodes.values()) yield { ...node };
  }

  transact(fn: () => void): void {
    fn();
  }

  propertyTypes(): ReadonlyMap<string, PropertyType> {
    return new Map(this.types);
  }

  setPropertyType(name: string, type: PropertyType | null): void {
    if (type === null) this.types.delete(name);
    else this.types.set(name, type);
    this._version++;
  }

  propertyVisibilities(): ReadonlyMap<string, PropertyVisibility> {
    return new Map(this.visibilities);
  }

  setPropertyVisibility(name: string, visibility: PropertyVisibility | null): void {
    if (visibility === null) this.visibilities.delete(name);
    else this.visibilities.set(name, visibility);
    this._version++;
  }
}
