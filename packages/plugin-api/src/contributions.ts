import type { SettingDefinition, TreeNode } from "@morphea/core";
import type * as Y from "yjs";

/**
 * O que um plugin pode registrar (Plugins e temas > pontos de extensão).
 *
 * Contrato de interface: vistas e editores recebem um elemento HTML e se
 * montam nele, como no Obsidian. A API não depende de React; um plugin pode
 * usar React, Svelte ou nada. Assim, atualizar o React do app não quebra plugins.
 */

/** Libera o que foi montado ou registrado. */
export interface Disposable {
  dispose(): void;
}

export interface CommandDefinition {
  /** "<plugin>.<nome>", ex.: "today.insert". */
  readonly id: string;
  /** Nome na paleta de comandos. */
  readonly title: string;
  /** Grupo na paleta, ex.: "Nota", "Canvas". */
  readonly category?: string;
  /** Atalho padrão, ex.: "Mod+Shift+D". O usuário pode trocar. */
  readonly keybinding?: string;
  /** Nome de um ícone Lucide, ex.: "calendar". */
  readonly icon?: string;
  /** Se o comando está disponível agora; padrão: sempre. */
  isEnabled?(workspace: Workspace): boolean;
  run(workspace: Workspace, args?: unknown): void | Promise<void>;
}

export type ViewLocation = "left" | "right" | "bottom" | "editor";

export interface ViewDefinition {
  readonly id: string;
  readonly title: string;
  readonly icon: string;
  /** Onde aparece por padrão. O usuário pode mover; nenhuma vista tem posição fixa. */
  readonly defaultLocation: ViewLocation;
  mount(container: HTMLElement, context: ViewContext): Disposable;
}

export interface ViewContext {
  readonly workspace: Workspace;
}

/** Ferramenta da caixa de ferramentas flutuante. Cada uma vira também um comando. */
export interface ToolDefinition {
  /** Id local ao tipo de documento: "rectangle" vira o comando "canvas.tool.rectangle". */
  readonly id: string;
  readonly title: string;
  readonly icon: string;
  /** Atalho de uma tecla, ativo só com o documento em foco: "R". */
  readonly key?: string;
  run(editor: EditorInstance): void;
}

export interface PropertyDefinition {
  readonly key: string;
  readonly title: string;
  readonly type: "text" | "date" | "list" | "tags" | "link";
}

export interface IndexedContent {
  /** Texto para a busca. */
  readonly text: string;
  readonly headings?: readonly string[];
  /** IDs de documentos do mesmo Space para os quais este documento aponta. */
  readonly links?: readonly string[];
}

export interface DocumentExporter {
  /** Extensão sem ponto: "md", "canvas". */
  readonly extension: string;
  readonly mimeType: string;
  run(doc: Y.Doc, node: TreeNode): string | Uint8Array;
}

export interface EditorContext {
  /** Conteúdo do documento; salvo sozinho pelo núcleo a cada mudança. */
  readonly doc: Y.Doc;
  readonly node: TreeNode;
  /** true para referências de outro Space e para a visão somente leitura. */
  readonly readOnly: boolean;
  readonly workspace: Workspace;
}

export interface EditorInstance extends Disposable {
  focus?(): void;
  /** Insere texto onde está o cursor. Opcional: nem todo tipo tem texto. */
  insertText?(text: string): void;
}

/** Um tipo de documento: Nota, Canvas, Grafo salvo ou o de um plugin (ADR-002). */
export interface DocumentTypeDefinition {
  /** Guardado em cada documento da árvore; nunca mude depois de publicado. */
  readonly id: string;
  readonly title: string;
  readonly icon: string;
  /** Rótulo da ação de criar, como "Nova página". Padrão: "Novo: <título>". API 0.1.1. */
  readonly createLabel?: string;
  mount(container: HTMLElement, context: EditorContext): EditorInstance;
  readonly tools?: readonly ToolDefinition[];
  readonly defaultProperties?: readonly PropertyDefinition[];
  readonly exporter?: DocumentExporter;
  index?(doc: Y.Doc): IndexedContent;
}

/** O que o shell oferece aos plugins sobre a janela. */
export interface Workspace {
  /** Editor da aba ativa, se houver. */
  activeEditor(): ActiveEditor | undefined;
  /** Aviso curto na interface. */
  notify(message: string, kind?: "info" | "error"): void;
}

export interface ActiveEditor {
  readonly node: TreeNode;
  readonly docType: string;
  readonly instance: EditorInstance;
}

export type { SettingDefinition };
