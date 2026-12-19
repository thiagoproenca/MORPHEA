import type { NodeId, ResolvedTree, Unsubscribe } from "@morphea/core";
import type { LinkRef, PluginHost, Y } from "@morphea/plugin-api";
import type { SpaceSession } from "../session";
import { resolveLink } from "./links";

/** Quanto esperar depois da última edição para reler os links de um documento. */
export const REINDEX_DELAY = 400;

export interface Backlink {
  readonly source: NodeId;
  /** Quantas vezes a origem aponta para o alvo. */
  readonly count: number;
}

/**
 * Índice de wikilinks do Space (Knowledge, ADR-005): os links de cada
 * documento, lidos pela função `index` do tipo dele. Ao abrir o Space, lê
 * todos; depois acompanha os documentos abertos para edição. Fica só na
 * memória por ora; o cache em disco chega com a busca (ADR-029).
 */
export class LinkIndex {
  private readonly entries = new Map<NodeId, readonly LinkRef[]>();
  private readonly listeners = new Set<() => void>();
  private stopTree: Unsubscribe | null = null;
  private disposed = false;
  private version = 0;

  constructor(
    private readonly session: SpaceSession,
    private readonly host: PluginHost,
  ) {}

  /** Lê todos os documentos. Resolve quando o índice está completo. */
  async start(concurrency = 4): Promise<void> {
    // Pode recomeçar depois de `dispose` (o React monta efeitos duas vezes em desenvolvimento).
    this.disposed = false;
    this.stopTree?.();
    this.stopTree = this.session.tree.events.on("tree.changed", ({ ids }) => this.onTreeChanged(ids));
    const tree = this.session.tree.resolved();
    const queue = [...tree.nodes.values()].filter((n) => n.kind === "document").map((n) => n.id);
    const worker = async (): Promise<void> => {
      for (let id = queue.shift(); id !== undefined && !this.disposed; id = queue.shift()) {
        await this.indexStored(id);
      }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
    this.notify();
  }

  dispose(): void {
    this.disposed = true;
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

  linksFrom(id: NodeId): readonly LinkRef[] {
    return this.entries.get(id) ?? [];
  }

  /** Documentos fora da lixeira que apontam para `target`, sem contar ele mesmo. */
  backlinks(target: NodeId, tree: ResolvedTree = this.session.tree.resolved()): Backlink[] {
    const out: Backlink[] = [];
    for (const [source, links] of this.entries) {
      if (source === target || tree.trashed.has(source) || !tree.nodes.has(source)) continue;
      const count = links.filter((l) => resolveLink(tree, l).id === target).length;
      if (count > 0) out.push({ source, count });
    }
    return out;
  }

  /** Links que guardam o ID `target` (não os que valem só pelo nome). */
  explicitLinksTo(target: NodeId): Backlink[] {
    const out: Backlink[] = [];
    for (const [source, links] of this.entries) {
      const count = links.filter((l) => l.target === target).length;
      if (count > 0) out.push({ source, count });
    }
    return out;
  }

  /** Relê um documento direto do Y.Doc (o editor dele está aberto). */
  indexDoc(id: NodeId, doc: Y.Doc): void {
    if (this.disposed) return;
    const node = this.session.tree.get(id);
    if (!node) return;
    const type = this.host.documentTypes.get(node.docType ?? "");
    let links: readonly LinkRef[] = [];
    try {
      links = type?.index?.(doc).links ?? [];
    } catch {
      // Um tipo que falha ao indexar não derruba o índice: fica sem links.
    }
    if (sameLinks(this.entries.get(id), links)) {
      if (!this.entries.has(id)) this.entries.set(id, links);
      return;
    }
    this.entries.set(id, links);
    this.notify();
  }

  private async indexStored(id: NodeId): Promise<void> {
    const node = this.session.tree.get(id);
    if (!node || !this.host.documentTypes.get(node.docType ?? "")?.index) {
      this.entries.set(id, []);
      return;
    }
    try {
      const handle = await this.session.openDocument(id);
      try {
        this.indexDoc(id, handle.doc);
      } finally {
        await handle.release();
      }
    } catch {
      // Arquivo ilegível: o documento mostra o erro ao abrir; aqui fica sem links.
      this.entries.set(id, []);
    }
  }

  private onTreeChanged(ids: readonly NodeId[]): void {
    const tree = this.session.tree.resolved();
    for (const id of ids) {
      const node = tree.nodes.get(id);
      if (!node) this.entries.delete(id);
      else if (node.kind === "document" && !this.entries.has(id)) this.entries.set(id, []);
    }
    // Renomear, mover ou excluir muda para onde os links resolvem.
    this.notify();
  }

  private notify(): void {
    this.version++;
    for (const l of [...this.listeners]) l();
  }
}

function sameLinks(a: readonly LinkRef[] | undefined, b: readonly LinkRef[]): boolean {
  if (!a || a.length !== b.length) return false;
  return a.every((l, i) => l.target === b[i]?.target && l.name === b[i]?.name);
}
