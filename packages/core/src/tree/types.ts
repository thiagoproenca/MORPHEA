/**
 * Árvore de um Space: projetos, pastas e documentos (Modelo de domínio).
 *
 * Projeto e pasta são estruturas quase iguais; o projeto tem significado
 * semântico e aparece no grafo (ADR-011). Qualquer estrutura, inclusive o
 * próprio Space, pode ter uma Nota associada opcional (ADR-017).
 */

export type NodeId = string;

/** `null` representa a raiz, isto é, o próprio Space. */
export type ParentId = NodeId | null;

export type NodeKind = "project" | "folder" | "document";

export type ContainerKind = Exclude<NodeKind, "document">;

export interface TreeNode {
  readonly id: NodeId;
  readonly kind: NodeKind;
  name: string;
  parentId: ParentId;
  /** Chave de ordenação fracionária entre irmãos. */
  order: string;
  /** Tipo de documento ("note", "canvas"...). Só para documentos. */
  docType?: string;
  /** "note": este documento é a Nota associada da estrutura-pai. */
  role?: "note";
  createdAt: number;
  updatedAt: number;
  /** Última vez que o nó mudou de lugar. Usado para desfazer ciclos. */
  movedAt: number;
  /**
   * Quando o item foi para a lixeira (ADR-027). Só o item excluído recebe a
   * marca; o que está dentro dele vai junto sem ser alterado, e volta junto.
   */
  trashedAt?: number;
}

export function isContainer(node: TreeNode): boolean {
  return node.kind !== "document";
}
