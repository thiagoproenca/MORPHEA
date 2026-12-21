import type { SettingDefinition, TreeNode, Unsubscribe } from "@morphea/core";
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

/**
 * Um wikilink (ADR-028). `target` é o ID do documento no mesmo Space; sem ele,
 * o link vale pelo nome (link pendente, ou `[[Nome]]` numa Nota de texto puro).
 * `name` é o nome visto ao criar o link: aparece se o alvo não existir mais.
 */
export interface LinkRef {
  readonly target?: string;
  readonly name: string;
  /**
   * Título dentro do documento, como `[[Nome#Título]]` no Obsidian. Com
   * `name` vazio e sem `target`, é um título do próprio documento
   * (`[[#Título]]`). API 0.2.5.
   *
   * Começando com `^`, é um bloco e não um título: `[[Nome#^id]]`, como no
   * Obsidian, com o ID do bloco (ADR-046). API 0.2.9.
   */
  readonly heading?: string;
}

export interface IndexedContent {
  /** Texto para a busca. */
  readonly text: string;
  readonly headings?: readonly string[];
  /**
   * Identidade de cada título de `headings`, na mesma ordem, que continua a
   * mesma quando o texto do título muda (o ID do bloco, na Página). Com ela,
   * renomear um título atualiza os links `[[Nome#Título]]` (ADR-045). API 0.2.8.
   */
  readonly headingIds?: readonly string[];
  /**
   * Blocos que um link `[[Nome#^id]]` pode apontar, na ordem, com o começo
   * do texto de cada um, para o menu e para o link mostrar (ADR-046). API 0.2.9.
   */
  readonly blocks?: readonly IndexedBlock[];
  /** Tags escritas no texto (`#tag`, sem o `#`), na ordem; use `findTags` (ADR-048). API 0.2.11. */
  readonly tags?: readonly string[];
  /** Wikilinks deste documento, na ordem em que aparecem (repetidos contam). API 0.2. */
  readonly links?: readonly LinkRef[];
}

export interface DocumentExporter {
  /**
   * Extensão sem ponto: "md", "canvas". Vazia: o nome do documento já tem a
   * extensão ("relatorio.pdf"), como num arquivo do Space. API 0.2.4.
   */
  readonly extension: string;
  readonly mimeType: string;
  /**
   * O conteúdo exportado, sem as propriedades: o app as põe no frontmatter.
   * `context` chega na exportação do Space e na visão Markdown (API 0.2.2).
   */
  run(doc: Y.Doc, node: TreeNode, context?: ExportContext): string | Uint8Array | Promise<string | Uint8Array>;
}

/** O que o app sabe na exportação e o plugin não. API 0.2.2. */
export interface ExportContext {
  /**
   * Como escrever o alvo de um wikilink no arquivo exportado: o nome, ou o
   * caminho quando há outro arquivo com o mesmo nome (como faz o Obsidian).
   */
  linkText(link: LinkRef): string;
  /**
   * Nome do arquivo de um anexo na exportação ("foto.png", dentro de
   * anexos/), ou `null` se a referência não for de um anexo do Space. API 0.2.3.
   */
  attachment?(ref: string): string | null;
  /** Bytes de um anexo do Space, para exportar o arquivo como ele é. API 0.2.4. */
  readAttachment?(ref: string): Promise<Uint8Array | null>;
  /**
   * Blocos que algum documento do Space aponta (`[[Nome#^id]]`; os IDs não se
   * repetem entre documentos): no Markdown, levam ` ^id` no fim, como o
   * Obsidian pede (ADR-046). Links de um documento para ele mesmo ficam por
   * conta do exportador. API 0.2.9.
   */
  readonly blockRefs?: ReadonlySet<string>;
}

/**
 * O que o editor recebe ao montar. O elemento `container` é um item de
 * flexbox em coluna, dentro da rolagem do documento, abaixo do título e das
 * propriedades (ADR-038): o editor deve crescer com o conteúdo (por exemplo,
 * `flex: 1`) e não rolar por dentro.
 *
 * O visual escolhido no menu Opções chega em variáveis CSS herdadas:
 * `--mo-doc-width` (46rem ou 100%), `--mo-doc-font` e `--mo-doc-font-size`.
 */
export interface EditorContext {
  /** Conteúdo do documento; salvo sozinho pelo núcleo a cada mudança. */
  readonly doc: Y.Doc;
  readonly node: TreeNode;
  /** true para referências de outro Space e para a visão somente leitura. */
  readonly readOnly: boolean;
  readonly workspace: Workspace;
  /** Anexos do documento (ADR-040). API 0.2.3; ausente onde não há onde guardar. */
  readonly assets?: DocumentAssets;
}

/**
 * Anexos: arquivos enviados, colados ou arrastados para dentro do documento.
 * O documento guarda só a referência "asset:<hash>"; o app guarda os bytes.
 */
export interface DocumentAssets {
  /** Guarda o arquivo e devolve a referência. Falha acima de 100 MB, com mensagem para a pessoa. */
  upload(file: File): Promise<string>;
  /** Endereço para mostrar o anexo (imagem, vídeo, download). Outros endereços voltam como estão. */
  url(ref: string): Promise<string>;
  /** Salva uma cópia do anexo no computador, com o nome dado. API 0.2.4. */
  download?(ref: string, name: string): Promise<void>;
}

export interface EditorInstance extends Disposable {
  focus?(): void;
  /** Insere texto onde está o cursor. Opcional: nem todo tipo tem texto. */
  insertText?(text: string): void;
  /**
   * Rola até o título e põe o cursor nele, para seguir `[[Nome#Título]]`.
   * Compara sem acento e sem maiúsculas. False se não houver esse título. API 0.2.5.
   * Com `^id`, vai até o bloco e o destaca (ADR-046). API 0.2.9.
   */
  reveal?(heading: string): boolean;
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
  /**
   * Faz os links deste documento que apontam para `from` apontarem para `to`.
   * Usado quando a pessoa cria uma página nova no lugar de uma que está na
   * lixeira e pede para ligar todos os links a ela. Retorna quantos mudaram.
   */
  retargetLinks?(doc: Y.Doc, from: string, to: string): number;
  /**
   * Um documento foi renomeado: links deste documento que valem pelo nome
   * antigo passam a valer para ele (o novo nome, ou o ID quando o tipo guarda
   * IDs). Links com ID não precisam mudar. Retorna quantos mudaram. API 0.2.1.
   */
  renameLinks?(doc: Y.Doc, rename: LinkRename): number;
  /**
   * Um título foi renomeado (ADR-045): links deste documento com o título
   * antigo, e que `matches` aceita (apontam para o documento do título),
   * passam a ter o título novo. Retorna quantos mudaram. API 0.2.8.
   */
  renameHeadingLinks?(doc: Y.Doc, rename: HeadingRename): number;
  /**
   * Este tipo guarda arquivos colocados no Space (ADR-040), como o "Arquivo"
   * que mostra PDF e imagem. Quando a pessoa importa um arquivo, o app usa o
   * tipo que o aceitar, cria o documento e chama `write`. API 0.2.4.
   */
  readonly importFile?: FileImporter;
  /**
   * Mostra o documento dentro de outro, só para leitura (`![[Nome]]`,
   * ADR-041): o conteúdo inteiro ou só a seção de `heading`. Deve acompanhar
   * as mudanças do documento. Sem isto, o app monta o editor em modo leitura,
   * sem seções. Embeds dentro dele aparecem como link, sem abrir de novo. API 0.2.6.
   */
  embed?(container: HTMLElement, context: EmbedContext): EditorInstance;
}

/** O que `embed` recebe: o documento embutido e, se houver, o título da seção. */
export interface EmbedContext {
  readonly doc: Y.Doc;
  readonly node: TreeNode;
  readonly workspace: Workspace;
  readonly assets?: DocumentAssets;
  /** Só a seção deste título (`![[Nome#Título]]`), do título até o próximo de nível igual ou maior. */
  readonly heading?: string;
}

/** Arquivo do computador que virou anexo do Space, para `importFile.write`. */
export interface ImportedFile {
  /** Referência "asset:<hash>" do anexo. */
  readonly ref: string;
  readonly name: string;
  readonly mime: string;
  readonly size: number;
}

export interface FileImporter {
  /**
   * Tipos MIME aceitos: "application/pdf", "image/*" ou "*\/*" para qualquer
   * um. O app prefere o padrão mais específico entre os tipos instalados.
   */
  readonly accepts: readonly string[];
  /** Grava no documento recém-criado o que ele precisa para mostrar o arquivo. */
  write(doc: Y.Doc, file: ImportedFile): void;
}

/** Um documento renomeado, para `renameLinks`. */
export interface LinkRename {
  readonly id: string;
  readonly from: string;
  readonly to: string;
}

/** Um bloco de um documento, para links `[[Nome#^id]]` (ADR-046). */
export interface IndexedBlock {
  readonly id: string;
  /** O começo do texto do bloco. */
  readonly text: string;
}

/** Um título renomeado, para `renameHeadingLinks`. */
export interface HeadingRename {
  readonly from: string;
  readonly to: string;
  /** true se o link aponta para o documento onde o título está. `[[#Título]]` vem com `name` vazio. */
  matches(link: LinkRef): boolean;
}

/** Um documento do Space, como os plugins o veem. */
export interface DocumentSummary {
  readonly id: string;
  readonly name: string;
  readonly docType: string;
  /** Onde está: "Banco de Dados › Provas", ou vazio na raiz. */
  readonly path: string;
  /** Outros nomes (`aliases`): `[[Apelido]]` também abre o documento (ADR-047). API 0.2.10. */
  readonly aliases?: readonly string[];
}

/** Como um link está agora: o alvo existe, está na lixeira ou não existe. */
export interface ResolvedLink {
  readonly status: "ok" | "trashed" | "missing";
  /** Documento encontrado (também quando está na lixeira). */
  readonly id?: string;
  /** Nome atual do alvo, ou o nome guardado no link quando não há alvo. */
  readonly name: string;
}

/** O que o shell oferece aos plugins sobre a janela. */
export interface Workspace {
  /** Editor da aba ativa, se houver. */
  activeEditor(): ActiveEditor | undefined;
  /** Aviso curto na interface. */
  notify(message: string, kind?: "info" | "error"): void;
  /** Documentos do Space fora da lixeira, para sugerir alvos de link. API 0.2. */
  documents(): readonly DocumentSummary[];
  /** Situação atual de um link. API 0.2. */
  resolveLink(link: LinkRef): ResolvedLink;
  /**
   * Segue um link a partir do documento `from`: abre o alvo, ou conduz a
   * pessoa quando ele está na lixeira ou não existe (ADR-028). Retorna o ID
   * a que o link deve apontar agora, ou null se ela desistiu. API 0.2.
   */
  followLink(link: LinkRef, from: TreeNode): Promise<string | null>;
  /** Títulos de um documento, na ordem, para o menu `[[Nome#`. API 0.2.5. */
  headingsOf?(id: string): readonly string[];
  /** Blocos de um documento, na ordem, para o menu `[[Nome#^` (ADR-046). API 0.2.9. */
  blocksOf?(id: string): readonly IndexedBlock[];
  /** Abre a busca pelos documentos com esta tag, como clicar numa tag no Obsidian (ADR-048). API 0.2.11. */
  searchTag?(tag: string): void;
  /** Tags em uso no Space, da mais usada para a menos, para sugerir (ADR-048). API 0.2.11. */
  allTags?(): readonly string[];
  /**
   * Mostra em `container` o documento de um link embutido (`![[Nome]]`): um
   * cabeçalho com o nome (clique segue o link) e o conteúdo só para leitura.
   * Cuida de alvo inexistente, na lixeira e de embed de si mesmo. API 0.2.6.
   */
  mountEmbed?(container: HTMLElement, link: LinkRef, from: TreeNode): Disposable;
  /** Abre um endereço https no navegador (o do sistema, no desktop). API 0.2.7. */
  openExternal?(url: string): void;
  /**
   * Avisa quando documentos são criados, renomeados, movidos ou excluídos.
   * API 0.2. Desde a 0.2.9, também quando o conteúdo lido de um documento
   * muda (títulos e blocos que os links mostram).
   */
  onDocumentsChange(listener: () => void): Unsubscribe;
}

export interface ActiveEditor {
  readonly node: TreeNode;
  readonly docType: string;
  readonly instance: EditorInstance;
}

export type { SettingDefinition };
