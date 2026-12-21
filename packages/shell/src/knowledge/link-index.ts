import { isLinkValue, propertyTags, type LinkValue, type NodeId, type ResolvedTree, type Unsubscribe } from "@morphea/core";
import {
  normalizeTag,
  Y,
  type IndexedBlock,
  type IndexedContent,
  type LinkRef,
  type PluginHost,
} from "@morphea/plugin-api";
import type { SpaceSession } from "../session";
import type { IndexCache } from "./index-cache";
import { documentProperties, normalizeName, resolveLink } from "./links";

/** Quanto esperar depois da última edição para reler os links de um documento. */
export const REINDEX_DELAY = 400;

/**
 * Quanto esperar o título parar de mudar antes de atualizar os links para ele
 * (ADR-045): digitar um título novo letra a letra atualiza os links uma vez só.
 */
export const HEADING_RENAME_DELAY = 1000;

/** Um título renomeado e quantos links mudaram (ADR-045). */
export interface HeadingRenameReport {
  readonly from: string;
  readonly to: string;
  readonly links: number;
}

/** Resultado de uma renomeação: quantos links mudaram, em quantos documentos. */
export interface RenameReport {
  readonly from: string;
  readonly to: string;
  readonly links: number;
  readonly documents: number;
}

export interface Backlink {
  readonly source: NodeId;
  /** Quantas vezes a origem aponta para o alvo. */
  readonly count: number;
}

/**
 * Índice de wikilinks do Space (Knowledge, ADR-005): os links de cada
 * documento, lidos pela função `index` do tipo dele. Ao abrir o Space, lê
 * todos; depois acompanha os documentos abertos para edição. Com um cache
 * (ADR-044), ao abrir só decodifica o que mudou desde a última vez.
 */
export class LinkIndex {
  private readonly entries = new Map<NodeId, readonly LinkRef[]>();
  /** Último nome conhecido de cada documento, para perceber renomeações. */
  private readonly names = new Map<NodeId, string>();
  /** Títulos de cada documento lido, para `[[Nome#Título]]` (API 0.2.5). */
  private readonly headings = new Map<NodeId, readonly string[]>();
  /** Blocos de cada documento lido, para `[[Nome#^id]]` (ADR-046). */
  private readonly blocks = new Map<NodeId, readonly IndexedBlock[]>();
  /** `#tags` escritas no texto de cada documento (ADR-048). */
  private readonly inlineTags = new Map<NodeId, readonly string[]>();
  private renaming: Promise<void> = Promise.resolve();
  /** Avisado depois de atualizar os links de uma renomeação. */
  onRenamed: ((report: RenameReport) => void) | null = null;
  /** Avisado depois de atualizar os links de um título renomeado (ADR-045). */
  onHeadingRenamed: ((report: HeadingRenameReport) => void) | null = null;
  /** Último texto (não vazio) de cada título, pela identidade dele, por documento. */
  private readonly headingTexts = new Map<NodeId, Map<string, string>>();
  /** Títulos que mudaram e esperam parar de mudar, com o texto de antes da mudança. */
  private readonly pendingHeadings = new Map<string, { doc: NodeId; id: string; from: string; timer: ReturnType<typeof setTimeout> }>();
  private readonly listeners = new Set<() => void>();
  private readonly contentListeners = new Set<(id: NodeId, content: IndexedContent | null) => void>();
  private started = false;
  private stopTree: Unsubscribe | null = null;
  private disposed = false;
  private version = 0;
  /** Leituras de cada documento aberto, para gravar no cache só a última. */
  private readonly liveReads = new Map<NodeId, number>();

  constructor(
    private readonly session: SpaceSession,
    private readonly host: PluginHost,
    private readonly cache?: IndexCache,
  ) {}

  /** Lê todos os documentos. Resolve quando o índice está completo. */
  async start(concurrency = 4): Promise<void> {
    // Pode recomeçar depois de `dispose` (o React monta efeitos duas vezes em desenvolvimento).
    this.disposed = false;
    this.stopTree?.();
    this.stopTree = this.session.tree.events.on("tree.changed", ({ ids }) => this.onTreeChanged(ids));
    await this.cache?.load();
    const tree = this.session.tree.resolved();
    const docs = [...tree.nodes.values()].filter((n) => n.kind === "document");
    for (const n of docs) this.names.set(n.id, n.name);
    const queue = docs.map((n) => n.id);
    const worker = async (): Promise<void> => {
      for (let id = queue.shift(); id !== undefined && !this.disposed; id = queue.shift()) {
        await this.indexStored(id);
      }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
    if (this.disposed) return;
    const now = this.session.tree.resolved();
    this.cache?.prune((id) => now.nodes.has(id));
    this.started = true;
    this.notify();
  }

  dispose(): void {
    this.disposed = true;
    for (const pending of this.pendingHeadings.values()) clearTimeout(pending.timer);
    this.pendingHeadings.clear();
    void this.cache?.dispose();
    this.stopTree?.();
    this.stopTree = null;
  }

  /** Muda sempre que algum link muda; serve de cache para quem desenha. */
  get revision(): number {
    return this.version;
  }

  onChange(listener: () => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Acompanha um documento aberto: cada edição relê os links dele, com uma
   * pequena espera. Retorna a função que para de acompanhar.
   */
  watch(id: NodeId, doc: Y.Doc): Unsubscribe {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onUpdate = () => {
      clearTimeout(timer);
      timer = setTimeout(() => this.indexDoc(id, doc), REINDEX_DELAY);
    };
    doc.on("update", onUpdate);
    return () => {
      doc.off("update", onUpdate);
      // Ao fechar a aba, relê na hora o que ficou pendente.
      if (timer !== undefined) {
        clearTimeout(timer);
        this.indexDoc(id, doc);
      }
    };
  }

  /** Blocos do documento, na ordem (ADR-046). */
  blocksOf(id: NodeId): readonly IndexedBlock[] {
    return this.blocks.get(id) ?? [];
  }

  /**
   * Tags de um documento (ADR-048): as escritas no texto e as da propriedade
   * `tags` (na página de um projeto ou pasta, as da estrutura), sem repetir.
   */
  tagsOf(id: NodeId): string[] {
    const out = new Map<string, string>();
    const props = propertyTags(documentProperties(this.session.tree.resolved(), id));
    for (const tag of [...props, ...(this.inlineTags.get(id) ?? [])]) {
      const key = normalizeTag(tag);
      if (key && !out.has(key)) out.set(key, tag);
    }
    return [...out.values()];
  }

  /** Tags em uso nos documentos fora da lixeira, da mais usada para a menos (ADR-048). */
  allTags(): string[] {
    const tree = this.session.tree.resolved();
    const counts = new Map<string, { tag: string; count: number }>();
    for (const node of tree.nodes.values()) {
      if (node.kind !== "document" || tree.trashed.has(node.id)) continue;
      for (const tag of this.tagsOf(node.id)) {
        const key = normalizeTag(tag);
        const seen = counts.get(key);
        if (seen) seen.count++;
        else counts.set(key, { tag, count: 1 });
      }
    }
    return [...counts.values()]
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, "pt-BR"))
      .map((t) => t.tag);
  }

  /** IDs dos blocos apontados por links `[[Nome#^id]]` de algum documento, para a exportação. */
  blockRefs(): Set<string> {
    const out = new Set<string>();
    for (const refs of this.entries.values()) {
      for (const l of refs) if (l.heading?.startsWith("^")) out.add(l.heading.slice(1));
    }
    return out;
  }

  /** Títulos do documento, na ordem (API 0.2.5). */
  headingsOf(id: NodeId): readonly string[] {
    return this.headings.get(id) ?? [];
  }

  /** true depois que todos os documentos foram lidos pela primeira vez. */
  get ready(): boolean {
    return this.started;
  }

  /**
   * Avisa o conteúdo lido de cada documento (para a busca, ADR-029): a cada
   * leitura, e `null` quando o documento deixa de existir. A leitura é a mesma
   * dos links, então abrir o Space lê cada documento uma vez só.
   */
  onContent(listener: (id: NodeId, content: IndexedContent | null) => void): Unsubscribe {
    this.contentListeners.add(listener);
    return () => this.contentListeners.delete(listener);
  }

  linksFrom(id: NodeId): readonly LinkRef[] {
    return this.entries.get(id) ?? [];
  }

  /**
   * Itens fora da lixeira que apontam para `target`, sem contar ele mesmo:
   * documentos pelo conteúdo e qualquer item por propriedades de link.
   */
  backlinks(target: NodeId, tree: ResolvedTree = this.session.tree.resolved()): Backlink[] {
    const counts = new Map<NodeId, number>();
    for (const [source, links] of this.allLinks()) {
      if (source === target || tree.trashed.has(source) || !tree.nodes.has(source)) continue;
      const count = links.filter((l) => resolveLink(tree, l).id === target).length;
      if (count > 0) counts.set(source, (counts.get(source) ?? 0) + count);
    }
    return [...counts].map(([source, count]) => ({ source, count }));
  }

  /** Links que guardam o ID `target` (não os que valem só pelo nome). */
  explicitLinksTo(target: NodeId): Backlink[] {
    const counts = new Map<NodeId, number>();
    for (const [source, links] of this.allLinks()) {
      const count = links.filter((l) => l.target === target).length;
      if (count > 0) counts.set(source, (counts.get(source) ?? 0) + count);
    }
    return [...counts].map(([source, count]) => ({ source, count }));
  }

  /** Links do conteúdo dos documentos e das propriedades de link de qualquer item. */
  private *allLinks(): Generator<[NodeId, readonly LinkRef[]]> {
    yield* this.entries;
    for (const [source, links] of propertyLinks(this.session.tree)) yield [source, links];
  }

  /** Relê um documento direto do Y.Doc (o editor dele está aberto). */
  indexDoc(id: NodeId, doc: Y.Doc): void {
    if (this.disposed) return;
    const node = this.session.tree.get(id);
    if (!node) return;
    const typeId = node.docType ?? "";
    const read = this.read(typeId, doc);
    // Só a edição de um documento aberto renomeia títulos; o que vem do disco já veio com os links certos.
    this.noticeHeadingRenames(id, read);
    const content = this.apply(id, read);
    const cache = this.cache;
    if (!cache) return;
    // O arquivo gravado é este mesmo estado (o salvamento grava `encodeStateAsUpdate`):
    // com o hash dele, a próxima abertura acha a leitura no cache.
    const seq = (this.liveReads.get(id) ?? 0) + 1;
    this.liveReads.set(id, seq);
    void sha256(Y.encodeStateAsUpdate(doc)).then((hash) => {
      if (this.liveReads.get(id) !== seq || !this.session.tree.get(id)) return;
      cache.set(id, hash, typeId, content);
    });
  }

  private read(typeId: string, doc: Y.Doc): IndexedContent {
    try {
      return this.host.documentTypes.get(typeId)?.index?.(doc) ?? { text: "" };
    } catch {
      // Um tipo que falha ao indexar não derruba o índice: fica sem conteúdo.
      return { text: "" };
    }
  }

  /** Usa o conteúdo lido (do documento ou do cache): busca, títulos e links. */
  private apply(id: NodeId, content: IndexedContent): IndexedContent {
    // Primeiro guarda, depois avisa: quem ouve (links mostrando títulos e blocos) lê o novo.
    this.headings.set(id, content.headings ?? []);
    this.blocks.set(id, content.blocks ?? []);
    this.inlineTags.set(id, content.tags ?? []);
    this.rememberHeadings(id, content);
    this.emitContent(id, content);
    const links = content.links ?? [];
    if (sameLinks(this.entries.get(id), links)) {
      if (!this.entries.has(id)) this.entries.set(id, links);
      return content;
    }
    this.entries.set(id, links);
    this.notify();
    return content;
  }

  private async indexStored(id: NodeId): Promise<void> {
    const node = this.session.tree.get(id);
    if (!node || !this.host.documentTypes.get(node.docType ?? "")?.index) {
      this.entries.set(id, []);
      if (node) this.emitContent(id, { text: "" });
      return;
    }
    const typeId = node.docType ?? "";
    try {
      const stored = await this.session.peekDocument?.(id);
      if (stored) {
        const cached = this.cache?.get(id, stored.hash, typeId);
        if (cached) {
          this.apply(id, cached);
          return;
        }
        const doc = stored.load();
        try {
          if (this.disposed) return;
          const content = this.apply(id, this.read(typeId, doc));
          this.cache?.set(id, stored.hash, typeId, content);
        } finally {
          doc.destroy();
        }
        return;
      }
      const handle = await this.session.openDocument(id);
      try {
        this.indexDoc(id, handle.doc);
      } finally {
        await handle.release();
      }
    } catch {
      // Arquivo ilegível: o documento mostra o erro ao abrir; aqui fica sem links.
      this.entries.set(id, []);
      this.emitContent(id, { text: "" });
    }
  }

  /** Guarda o texto atual de cada título com identidade; um título esvaziado guarda o anterior. */
  private rememberHeadings(id: NodeId, content: IndexedContent): void {
    const ids = content.headingIds;
    if (!ids) return;
    let texts = this.headingTexts.get(id);
    if (!texts) this.headingTexts.set(id, (texts = new Map()));
    (content.headings ?? []).forEach((text, i) => {
      const key = ids[i];
      if (key && text.trim() !== "") texts.set(key, text);
    });
  }

  /**
   * Compara os títulos lidos com os de antes, pela identidade (ADR-045): um
   * título com outro texto agenda a atualização dos links, que espera o texto
   * parar de mudar e guarda o texto de antes da primeira mudança.
   */
  private noticeHeadingRenames(doc: NodeId, content: IndexedContent): void {
    const ids = content.headingIds;
    const before = this.headingTexts.get(doc);
    if (!ids || !before) return;
    (content.headings ?? []).forEach((text, i) => {
      const id = ids[i];
      const old = id ? before.get(id) : undefined;
      if (!id || old === undefined || text.trim() === "" || foldHeading(old) === foldHeading(text)) return;
      const key = `${doc}\u0000${id}`;
      const pending = this.pendingHeadings.get(key);
      if (pending) clearTimeout(pending.timer);
      const from = pending?.from ?? old;
      const timer = setTimeout(() => this.fireHeadingRename(key), HEADING_RENAME_DELAY);
      this.pendingHeadings.set(key, { doc, id, from, timer });
    });
  }

  private fireHeadingRename(key: string): void {
    const pending = this.pendingHeadings.get(key);
    this.pendingHeadings.delete(key);
    if (!pending || this.disposed) return;
    const { doc, id, from } = pending;
    const to = this.headingTexts.get(doc)?.get(id);
    if (!to || foldHeading(to) === foldHeading(from) || !this.session.tree.get(doc)) return;
    // Outro título do documento ainda tem o texto antigo: os links continuam valendo para ele.
    if ((this.headings.get(doc) ?? []).some((h) => foldHeading(h) === foldHeading(from))) return;
    this.renaming = this.renaming.then(() => this.applyHeadingRename(doc, from, to)).catch(() => undefined);
  }

  /** Links para `from` no documento `target` passam a apontar para `to`, onde estiverem. */
  private async applyHeadingRename(target: NodeId, from: string, to: string): Promise<void> {
    if (this.disposed) return;
    const tree = this.session.tree.resolved();
    const old = foldHeading(from);
    // O próprio documento (`[[#Título]]`) e quem tem link para o título antigo dele.
    const sources = new Set<NodeId>([target]);
    for (const [source, refs] of this.entries) {
      if (refs.some((l) => l.heading !== undefined && foldHeading(l.heading) === old && resolveLink(tree, l).id === target)) {
        sources.add(source);
      }
    }
    let links = 0;
    for (const source of sources) {
      const node = this.session.tree.get(source);
      const type = this.host.documentTypes.get(node?.docType ?? "");
      if (!node || tree.trashed.has(source) || !type?.renameHeadingLinks) continue;
      const handle = await this.session.openDocument(source);
      try {
        const changed = type.renameHeadingLinks(handle.doc, {
          from,
          to,
          matches: (link) => (!link.target && !link.name ? source === target : resolveLink(tree, link).id === target),
        });
        if (changed > 0) {
          links += changed;
          this.indexDoc(source, handle.doc);
        }
      } finally {
        await handle.release();
      }
    }
    if (links > 0) this.onHeadingRenamed?.({ from, to, links });
  }

  private emitContent(id: NodeId, content: IndexedContent | null): void {
    for (const l of [...this.contentListeners]) l(id, content);
  }

  /** Espera as atualizações de renomeação em andamento (para testes e para fechar). */
  idle(): Promise<void> {
    return this.renaming;
  }

  private onTreeChanged(ids: readonly NodeId[]): void {
    const tree = this.session.tree.resolved();
    for (const id of ids) {
      const node = tree.nodes.get(id);
      if (!node) {
        this.entries.delete(id);
        this.names.delete(id);
        this.cache?.delete(id);
        this.headingTexts.delete(id);
        this.headings.delete(id);
        this.blocks.delete(id);
        this.inlineTags.delete(id);
        this.emitContent(id, null);
        continue;
      }
      if (node.kind !== "document") continue;
      if (!this.entries.has(id)) this.entries.set(id, []);
      const before = this.names.get(id);
      this.names.set(id, node.name);
      if (before !== undefined && normalizeName(before) !== normalizeName(node.name)) {
        const rename = { id, from: before, to: node.name };
        this.renaming = this.renaming.then(() => this.applyRename(rename)).catch(() => undefined);
      }
    }
    // Renomear, mover ou excluir muda para onde os links resolvem.
    this.notify();
  }

  /**
   * Links que valem pelo nome antigo passam a valer para o documento
   * renomeado (ADR-028). Se outro documento ainda tem o nome antigo, os links
   * continuam apontando para ele e nada muda.
   */
  private async applyRename(rename: { id: NodeId; from: string; to: string }): Promise<void> {
    if (this.disposed) return;
    const tree = this.session.tree.resolved();
    const old = normalizeName(rename.from);
    for (const node of tree.nodes.values()) {
      if (node.kind === "document" && !tree.trashed.has(node.id) && normalizeName(node.name) === old) return;
    }
    let links = 0;
    let documents = 0;
    // Propriedades de link pendentes com o nome antigo passam a guardar o ID.
    const tree2 = this.session.tree;
    for (const node of tree.nodes.values()) {
      let touched = false;
      for (const [name, value] of Object.entries(node.properties ?? {})) {
        if (tree2.propertyType(name) !== "link" || !isLinkValue(value) || value.target) continue;
        if (normalizeName(value.name) !== old) continue;
        tree2.setProperty(node.id, name, { target: rename.id, name: rename.to });
        links++;
        touched = true;
      }
      if (touched) documents++;
    }
    for (const [source, refs] of [...this.entries]) {
      if (!refs.some((l) => !l.target && normalizeName(l.name) === old)) continue;
      const node = this.session.tree.get(source);
      const type = this.host.documentTypes.get(node?.docType ?? "");
      if (!node || !type?.renameLinks) continue;
      const handle = await this.session.openDocument(source);
      try {
        const changed = type.renameLinks(handle.doc, rename);
        if (changed > 0) {
          links += changed;
          documents++;
        }
        this.indexDoc(source, handle.doc);
      } finally {
        await handle.release();
      }
    }
    if (links > 0) this.onRenamed?.({ from: rename.from, to: rename.to, links, documents });
  }

  private notify(): void {
    this.version++;
    for (const l of [...this.listeners]) l();
  }
}

/** Propriedades do tipo link de cada item, como `LinkRef`. */
export function propertyLinks(tree: {
  resolved(): ResolvedTree;
  propertyType(name: string): string | undefined;
}): Map<NodeId, LinkRef[]> {
  const out = new Map<NodeId, LinkRef[]>();
  for (const node of tree.resolved().nodes.values()) {
    for (const [name, value] of Object.entries(node.properties ?? {})) {
      if (tree.propertyType(name) !== "link" || !isLinkValue(value)) continue;
      const link: LinkValue = value;
      if (!link.target && link.name.trim() === "") continue;
      const list = out.get(node.id) ?? [];
      list.push(link.target ? { target: link.target, name: link.name } : { name: link.name });
      out.set(node.id, list);
    }
  }
  return out;
}

function sameLinks(a: readonly LinkRef[] | undefined, b: readonly LinkRef[]): boolean {
  if (!a || a.length !== b.length) return false;
  return a.every((l, i) => l.target === b[i]?.target && l.name === b[i]?.name && l.heading === b[i]?.heading);
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes.slice().buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Títulos valem sem acento e sem maiúsculas, como em `[[Nome#Título]]`. */
function foldHeading(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").trim();
}
