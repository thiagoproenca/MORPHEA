import type { NodeId } from "@morphea/core";
import type { IndexedBlock, IndexedContent, LinkRef, PluginHost } from "@morphea/plugin-api";

/**
 * Formato do arquivo. Suba quando o que vai nele muda, ou quando um tipo de
 * documento embutido passa a extrair o conteúdo de outro jeito sem trocar a
 * versão do plugin: o cache antigo é descartado e tudo é lido de novo.
 */
export const INDEX_CACHE_FORMAT = 4;

/** Espera depois da última mudança para gravar o cache. */
export const INDEX_CACHE_DELAY = 2000;

/** Onde o app guarda o cache de um Space: fora da pasta dele (ADR-044). */
export interface IndexCacheFile {
  read(): Promise<Uint8Array | null>;
  write(data: Uint8Array): Promise<void>;
}

interface Entry {
  /** SHA-256 dos bytes do arquivo do documento quando foi lido. */
  readonly hash: string;
  /** Tipo do documento: outro tipo lê outro conteúdo. */
  readonly type: string;
  readonly content: IndexedContent;
}

/** Plugins ativos e versões: um plugin novo ou atualizado pode ler diferente. */
export function indexSignature(host: PluginHost): string {
  const plugins = host
    .list()
    .filter((p) => p.state === "active")
    .map((p) => `${p.manifest.id}@${p.manifest.version}`)
    .sort();
  return [`formato ${INDEX_CACHE_FORMAT}`, ...plugins].join("|");
}

/**
 * Cache do conteúdo lido de cada documento (texto, títulos e links), para
 * abrir o Space sem decodificar de novo o que não mudou (ADR-044). Como o
 * cache de metadados do Obsidian: fica no app, não na pasta, e pode ser
 * apagado a qualquer hora. Vale só com o mesmo hash dos bytes gravados, então
 * um arquivo trocado por fora (sincronização, outro computador) é lido de novo.
 */
export class IndexCache {
  private readonly entries = new Map<NodeId, Entry>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private writing: Promise<void> = Promise.resolve();
  private dirty = false;
  private disposed = false;

  constructor(
    private readonly file: IndexCacheFile | undefined,
    private readonly signature: string,
    private readonly delay = INDEX_CACHE_DELAY,
  ) {}

  /** Lê o arquivo. Ilegível, de outro formato ou de outros plugins: começa vazio. */
  async load(): Promise<void> {
    if (!this.file) return;
    let bytes: Uint8Array | null = null;
    try {
      bytes = await this.file.read();
    } catch {
      return;
    }
    if (!bytes || bytes.length === 0) return;
    try {
      const data = JSON.parse(new TextDecoder().decode(bytes)) as { signature?: unknown; docs?: unknown };
      if (data.signature !== this.signature || typeof data.docs !== "object" || data.docs === null) return;
      for (const [id, raw] of Object.entries(data.docs as Record<string, unknown>)) {
        const entry = parseEntry(raw);
        if (entry) this.entries.set(id, entry);
      }
    } catch {
      // Cache estragado só custa ler os documentos de novo.
    }
  }

  get size(): number {
    return this.entries.size;
  }

  /** O conteúdo guardado, se o arquivo e o tipo são os mesmos de quando foi lido. */
  get(id: NodeId, hash: string, type: string): IndexedContent | undefined {
    const entry = this.entries.get(id);
    return entry && entry.hash === hash && entry.type === type ? entry.content : undefined;
  }

  set(id: NodeId, hash: string, type: string, content: IndexedContent): void {
    const entry: Entry = {
      hash,
      type,
      content: {
        text: content.text,
        ...(content.headings?.length ? { headings: [...content.headings] } : {}),
        ...(content.headingIds?.length ? { headingIds: [...content.headingIds] } : {}),
        ...(content.blocks?.length ? { blocks: content.blocks.map((b) => ({ id: b.id, text: b.text })) } : {}),
        ...(content.tags?.length ? { tags: [...content.tags] } : {}),
        ...(content.links?.length ? { links: content.links.map(copyLink) } : {}),
      },
    };
    const before = this.entries.get(id);
    if (before && before.hash === hash && before.type === type) return;
    this.entries.set(id, entry);
    this.changed();
  }

  delete(id: NodeId): void {
    if (this.entries.delete(id)) this.changed();
  }

  /** Tira o que não é mais da árvore (documentos apagados de vez). */
  prune(keep: (id: NodeId) => boolean): void {
    let changed = false;
    for (const id of [...this.entries.keys()]) {
      if (!keep(id)) {
        this.entries.delete(id);
        changed = true;
      }
    }
    if (changed) this.changed();
  }

  /** Grava agora o que estiver pendente. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.file || !this.dirty) return this.writing;
    this.dirty = false;
    const file = this.file;
    const docs: Record<string, Entry> = {};
    for (const [id, entry] of this.entries) docs[id] = entry;
    const bytes = new TextEncoder().encode(JSON.stringify({ format: INDEX_CACHE_FORMAT, signature: this.signature, docs }));
    this.writing = this.writing.then(() =>
      file.write(bytes).catch(() => {
        // Sem espaço ou sem permissão: o app funciona sem cache, só abre mais devagar.
      }),
    );
    return this.writing;
  }

  /** Grava o pendente; daqui em diante, cada mudança grava na hora (trocar de Space, fechar). */
  dispose(): Promise<void> {
    this.disposed = true;
    return this.flush();
  }

  private changed(): void {
    this.dirty = true;
    if (!this.file) return;
    // Depois de fechar (a última leitura de uma aba chega depois): grava já.
    if (this.disposed) {
      void this.flush();
      return;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.delay);
  }
}

function copyLink(l: LinkRef): LinkRef {
  return {
    ...(l.target !== undefined ? { target: l.target } : {}),
    name: l.name,
    ...(l.heading !== undefined ? { heading: l.heading } : {}),
  };
}

function parseEntry(raw: unknown): Entry | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { hash, type, content } = raw as { hash?: unknown; type?: unknown; content?: unknown };
  if (typeof hash !== "string" || typeof type !== "string" || typeof content !== "object" || content === null) return null;
  const { text, headings, headingIds, blocks, tags, links } = content as {
    text?: unknown;
    blocks?: unknown;
    tags?: unknown;
    headings?: unknown;
    headingIds?: unknown;
    links?: unknown;
  };
  if (typeof text !== "string") return null;
  if (headings !== undefined && !(Array.isArray(headings) && headings.every((h) => typeof h === "string"))) return null;
  if (headingIds !== undefined && !(Array.isArray(headingIds) && headingIds.every((h) => typeof h === "string"))) return null;
  if (links !== undefined && !(Array.isArray(links) && links.every(isLink))) return null;
  if (blocks !== undefined && !(Array.isArray(blocks) && blocks.every(isBlock))) return null;
  if (tags !== undefined && !(Array.isArray(tags) && tags.every((t) => typeof t === "string"))) return null;
  return {
    hash,
    type,
    content: {
      text,
      ...(headings ? { headings: headings as string[] } : {}),
      ...(headingIds ? { headingIds: headingIds as string[] } : {}),
      ...(blocks ? { blocks: (blocks as IndexedBlock[]).map((b) => ({ id: b.id, text: b.text })) } : {}),
      ...(tags ? { tags: tags as string[] } : {}),
      ...(links ? { links: (links as LinkRef[]).map(copyLink) } : {}),
    },
  };
}

function isBlock(value: unknown): value is IndexedBlock {
  if (typeof value !== "object" || value === null) return false;
  const { id, text } = value as { id?: unknown; text?: unknown };
  return typeof id === "string" && typeof text === "string";
}

function isLink(value: unknown): value is LinkRef {
  if (typeof value !== "object" || value === null) return false;
  const { target, name, heading } = value as { target?: unknown; name?: unknown; heading?: unknown };
  return (
    typeof name === "string" &&
    (target === undefined || typeof target === "string") &&
    (heading === undefined || typeof heading === "string")
  );
}
