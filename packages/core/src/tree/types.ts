/**
 * Árvore de um Space: projetos, pastas e documentos (Modelo de domínio).
 *
 * Projeto e pasta são estruturas quase iguais; o projeto tem significado
 * semântico e aparece no grafo (ADR-011). Qualquer estrutura, inclusive o
 * próprio Space, pode ter uma Nota associada opcional (ADR-017).
 */

import type { PropertyValue } from "../properties/types";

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
  /**
   * Metadados (ADR-030): nome → valor. O tipo de cada nome vale para o Space
   * inteiro e fica no armazenamento, não aqui. Ausente = sem propriedades.
   */
  properties?: Readonly<Record<string, PropertyValue>>;
  /**
   * Ícone do item (ADR-038): "emoji:🎓" ou "lucide:book-open". Ausente = o
   * ícone do tipo.
   */
  icon?: string;
  /**
   * Última edição de conteúdo, nome ou propriedades (ADR-038). Mover não conta.
   * Ausente = nunca editado depois de criado.
   */
  editedAt?: number;
  /** Visual do documento (ADR-038), escolhido no menu Opções. Só documentos. */
  fullWidth?: true;
  smallText?: true;
  font?: DocumentFont;
  /** Edição bloqueada: o documento abre só para leitura até desbloquear. */
  locked?: true;
  /**
   * Capa (ADR-040): "asset:<hash>" (imagem enviada) ou "color:<nome>" (cor ou
   * gradiente da galeria). Só documentos.
   */
  cover?: string;
  /** Posição vertical da imagem da capa, de 0 (topo) a 100 (base). Ausente = 50. */
  coverY?: number;
}

/** Fonte do documento além da padrão, como no Notion. */
export type DocumentFont = "serif" | "mono";
export const DOCUMENT_FONTS: readonly DocumentFont[] = ["serif", "mono"];

/** O que o menu Opções muda num documento; `false`/`null` volta ao padrão. */
export interface DocumentDisplay {
  fullWidth?: boolean;
  smallText?: boolean;
  font?: DocumentFont | null;
  locked?: boolean;
}

export function isContainer(node: TreeNode): boolean {
  return node.kind !== "document";
}
