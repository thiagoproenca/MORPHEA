import { isLinkValue, type NodeId, type ResolvedTree, type SpaceTree, type Unsubscribe } from "@morphea/core";
import { tagMatches, type IndexedContent } from "@morphea/plugin-api";
import MiniSearch from "minisearch";
import type { LinkIndex } from "./link-index";
import { documentProperties, pathOf } from "./links";

/** Separa `tag:nome` e `#nome` (ADR-048) das palavras da busca. */
export function splitQuery(query: string): { tags: string[]; text: string } {
  const tags: string[] = [];
  const text = query.replace(/(^|\s)(?:tag:#?|#)([^\s#]+)/giu, (_, space: string, tag: string) => {
    tags.push(tag);
    return space;
  });
  return { tags, text };
}

/** Sem acentos e sem maiúsculas: "Cálculo" e "calculo" são o mesmo termo. */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");
}

/** Uma letra sem acento e minúscula, mantendo o tamanho (para marcar trechos). */
function foldChar(c: string): string {
  const f = fold(c);
  return f.length === 1 ? f : c.toLocaleLowerCase("pt-BR");
}

/** Palavras da busca, já sem acento. */
export function queryTerms(query: string): string[] {
  return fold(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t !== "");
}

export interface Snippet {
  readonly text: string;
  /** Trechos que batem com a busca: [início, fim) dentro de `text`. */
  readonly marks: readonly (readonly [number, number])[];
}

export interface SearchHit {
  readonly id: NodeId;
  readonly name: string;
  readonly path: string;
  readonly docType: string;
  readonly icon?: string;
  readonly score: number;
  /** Onde o nome bate com a busca, para destacar. */
  readonly nameMarks: readonly (readonly [number, number])[];
  readonly snippets: readonly Snippet[];
}

const SNIPPET_LENGTH = 140;
const MAX_SNIPPETS = 3;

/** Onde os termos aparecem no texto, sempre no começo de uma palavra (a busca é por prefixo). */
export function findMarks(text: string, terms: readonly string[]): [number, number][] {
  const folded = Array.from(text, foldChar).join("");
  const marks: [number, number][] = [];
  for (const term of terms) {
    let at = folded.indexOf(term);
    while (at >= 0) {
      const before = at === 0 ? "" : folded[at - 1] ?? "";
      if (!/[\p{L}\p{N}]/u.test(before)) marks.push([at, at + term.length]);
      at = folded.indexOf(term, at + 1);
    }
  }
  marks.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  // Junta marcas sobrepostas.
  const merged: [number, number][] = [];
  for (const m of marks) {
    const last = merged.at(-1);
    if (last && m[0] <= last[1]) last[1] = Math.max(last[1], m[1]);
    else merged.push([m[0], m[1]]);
  }
  return merged;
}

/**
 * Trechos do texto com os termos, até três: a linha onde aparecem, cortada em
 * volta da primeira ocorrência quando é longa.
 */
export function snippetsFor(text: string, terms: readonly string[]): Snippet[] {
  const out: Snippet[] = [];
  for (const line of text.split("\n")) {
    const marks = findMarks(line, terms);
    const first = marks[0];
    if (!first) continue;
    let start = 0;
    let end = line.length;
    if (line.length > SNIPPET_LENGTH) {
      start = Math.max(0, first[0] - Math.floor(SNIPPET_LENGTH / 3));
      end = Math.min(line.length, start + SNIPPET_LENGTH);
    }
    const prefix = start > 0 ? "…" : "";
    const suffix = end < line.length ? "…" : "";
    const shift = prefix.length - start;
    out.push({
      text: `${prefix}${line.slice(start, end)}${suffix}`,
      marks: marks
        .filter(([a, b]) => a >= start && b <= end)
        .map(([a, b]) => [a + shift, b + shift] as const),
    });
    if (out.length === MAX_SNIPPETS) break;
  }
  return out;
}

interface Entry {
  id: NodeId;
  name: string;
  path: string;
  headings: string;
  text: string;
  props: string;
}

/** Texto das propriedades de um item: nome e valor de cada uma, para a busca. */
function propertiesText(properties: Readonly<Record<string, unknown>> | undefined): string {
  if (!properties) return "";
  return Object.entries(properties)
    .map(([name, value]) => {
      const v = Array.isArray(value) ? value.join(" ") : isLinkValue(value) ? value.name : String(value);
      return `${name}: ${v}`;
    })
    .join("\n");
}

/**
 * Busca no Space (ADR-029): MiniSearch, em memória, igual na web e no
 * desktop. Indexa nome, caminho, títulos, texto e propriedades dos documentos
 * fora da lixeira. O conteúdo vem do índice de links, que já lê cada
 * documento; nome, caminho e propriedades vêm da árvore.
 */
export class SearchIndex {
  private readonly index = new MiniSearch<Entry>({
    fields: ["name", "headings", "text", "props", "path"],
    storeFields: [],
    processTerm: (term) => {
      const f = fold(term);
      return f === "" ? null : f;
    },
    searchOptions: {
      boost: { name: 4, headings: 2, props: 1.5, path: 0.5 },
      prefix: true,
      fuzzy: (term) => (term.length > 4 ? 0.2 : false),
      combineWith: "AND",
    },
  });
  /** Conteúdo lido de cada documento (também dos que estão na lixeira, para restaurar). */
  private readonly contents = new Map<NodeId, IndexedContent>();
  /** O que está no MiniSearch agora, para só reindexar o que mudou. */
  private readonly indexed = new Map<NodeId, Entry>();
  private readonly stops: Unsubscribe[] = [];
  private readonly listeners = new Set<() => void>();
  private version = 0;

  constructor(
    private readonly tree: SpaceTree,
    private readonly links: LinkIndex,
  ) {
    this.stops.push(
      links.onContent((id, content) => {
        if (content) this.contents.set(id, content);
        else this.contents.delete(id);
        this.sync([id]);
      }),
      tree.events.on("tree.changed", () => this.sync()),
    );
    this.sync();
  }

  dispose(): void {
    for (const stop of this.stops.splice(0)) stop();
    this.listeners.clear();
  }

  get revision(): number {
    return this.version;
  }

  get size(): number {
    return this.indexed.size;
  }

  onChange(listener: () => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Busca. `tag:nome` ou `#nome` filtram pela tag, também a de dentro
   * (`tag:bd` acha `#bd/sql`), como no Obsidian (ADR-048); as outras palavras
   * buscam no texto, e tudo precisa bater.
   */
  search(query: string, limit = 50): SearchHit[] {
    const { tags, text } = splitQuery(query);
    const terms = queryTerms(text);
    if (terms.length === 0 && tags.length === 0) return [];
    const resolved = this.tree.resolved();
    const tagged = (id: NodeId) => {
      const own = this.links.tagsOf(id);
      return tags.every((wanted) => own.some((t) => tagMatches(t, wanted)));
    };
    const found: { id: NodeId; score: number }[] =
      terms.length > 0
        ? this.index
            .search(terms.join(" "))
            .map((r) => ({ id: r.id as NodeId, score: r.score }))
            .filter((r) => tags.length === 0 || tagged(r.id))
        : [...this.indexed.values()]
            .filter((e) => tagged(e.id))
            .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
            .map((e) => ({ id: e.id, score: 1 }));
    // Só tag: o trecho mostrado é onde ela está escrita.
    const shown = terms.length > 0 ? terms : tags.flatMap((t) => queryTerms(t));
    return found
      .slice(0, limit)
      .map((r): SearchHit | null => {
        const entry = this.indexed.get(r.id);
        const node = resolved.nodes.get(r.id);
        if (!entry || !node) return null;
        // Trechos do texto; se o termo só aparece em títulos ou propriedades, de lá.
        let snippets = snippetsFor(entry.text, shown);
        if (snippets.length === 0) snippets = snippetsFor(`${entry.headings}\n${entry.props}`, shown);
        return {
          id: entry.id,
          name: entry.name,
          path: entry.path,
          docType: node.docType ?? "",
          ...(node.icon ? { icon: node.icon } : {}),
          score: r.score,
          nameMarks: findMarks(entry.name, shown),
          snippets,
        };
      })
      .filter((h): h is SearchHit => h !== null);
  }

  /** Reindexa o que mudou: tudo, ou só `ids` quando se sabe quais. */
  private sync(ids?: readonly NodeId[]): void {
    const resolved = this.tree.resolved();
    const candidates = ids ?? [...new Set([...resolved.nodes.keys(), ...this.indexed.keys()])];
    let changed = false;
    for (const id of candidates) {
      const next = this.entryFor(resolved, id);
      const current = this.indexed.get(id);
      if (!next) {
        if (current) {
          this.index.discard(id);
          this.indexed.delete(id);
          changed = true;
        }
        continue;
      }
      if (current && sameEntry(current, next)) continue;
      if (current) this.index.replace(next);
      else this.index.add(next);
      this.indexed.set(id, next);
      changed = true;
    }
    if (changed) {
      this.version++;
      for (const l of [...this.listeners]) l();
    }
  }

  private entryFor(tree: ResolvedTree, id: NodeId): Entry | null {
    const node = tree.nodes.get(id);
    if (!node || node.kind !== "document" || tree.trashed.has(id)) return null;
    const content = this.contents.get(id);
    return {
      id,
      name: node.name,
      path: pathOf(tree, id),
      headings: (content?.headings ?? []).join("\n"),
      text: content?.text ?? "",
      // Na página de um projeto ou pasta, as propriedades são as da estrutura (ADR-030).
      props: propertiesText(documentProperties(tree, id)),
    };
  }
}

function sameEntry(a: Entry, b: Entry): boolean {
  return a.name === b.name && a.path === b.path && a.headings === b.headings && a.text === b.text && a.props === b.props;
}
