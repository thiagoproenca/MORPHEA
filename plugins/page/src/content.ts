import { findTags, Y, type HeadingRename, type IndexedBlock, type LinkRef } from "@morphea/plugin-api";
import { WIKILINK_TYPE } from "./keys";
import { EMBED_TYPE, WEB_EMBED_TYPE } from "./keys-embed";

export interface PageText {
  /** Uma linha por bloco com texto, na ordem do documento. */
  readonly lines: readonly string[];
  readonly headings: readonly string[];
  /** ID do bloco de cada título, na mesma ordem (ADR-045). */
  readonly headingIds: readonly string[];
  /** Blocos com texto e o começo dele, para `[[Nome#^id]]` (ADR-046). */
  readonly blocks: readonly IndexedBlock[];
  /** `#tags` escritas no texto, fora de código (ADR-048). */
  readonly tags: readonly string[];
  /** Wikilinks na ordem em que aparecem. */
  readonly links: readonly LinkRef[];
}

type XmlNode = Y.XmlElement | Y.XmlText | Y.XmlHook;

function isElement(node: unknown): node is Y.XmlElement {
  return typeof node === "object" && node !== null && "nodeName" in node && "toArray" in node;
}

function isText(node: unknown): node is Y.XmlText {
  return typeof node === "object" && node !== null && "toDelta" in node && !("nodeName" in node);
}

/** Texto puro de um `Y.XmlText`, sem as marcas de formatação. */
function plain(text: Y.XmlText): string {
  return (text.toDelta() as { insert?: unknown }[])
    .map((op) => (typeof op.insert === "string" ? op.insert : ""))
    .join("");
}

/** Quanto do texto de cada bloco vai para o índice (o menu e o link mostram o começo). */
const BLOCK_TEXT = 120;

/**
 * Lê o texto de uma Página direto do Yjs, sem montar o editor. Serve para a
 * busca e para o índice de wikilinks, que precisam ler muitos documentos.
 * Cada bloco de texto vira uma linha; títulos também vão para `headings`.
 */
export function pageText(fragment: Y.XmlFragment): PageText {
  const lines: string[] = [];
  const headings: string[] = [];
  const headingIds: string[] = [];
  const blocks: IndexedBlock[] = [];
  const tags: string[] = [];
  const links: LinkRef[] = [];
  const visit = (node: XmlNode): void => {
    if (!isElement(node)) return;
    // `![[Nome]]` conta como link, como no Obsidian (ADR-041).
    // Site embutido: o endereço entra na busca (ADR-042).
    if (node.nodeName === WEB_EMBED_TYPE) {
      const url = node.getAttribute("url");
      if (typeof url === "string" && url !== "") lines.push(url);
      return;
    }
    if (node.nodeName === EMBED_TYPE) {
      const link = readLink(node);
      if (link.target || link.name) links.push(link);
      return;
    }
    let line = "";
    for (const child of node.toArray() as XmlNode[]) {
      if (isText(child)) line += plain(child);
      else if (isElement(child) && child.nodeName === WIKILINK_TYPE) {
        // O link faz parte da linha: o nome dele entra no texto da busca.
        const link = readLink(child);
        // `[[#Título]]` é da própria página: não é link para outro documento.
        if (link.target || link.name) links.push(link);
        line += link.name || link.heading || "";
      } else visit(child);
    }
    const trimmed = line.trim();
    if (trimmed === "") return;
    lines.push(trimmed);
    // Em bloco de código, `#` é código, não tag (como no Obsidian).
    if (node.nodeName !== "codeBlock") for (const t of findTags(line)) tags.push(t.tag);
    // O bloco (blockContainer) em volta guarda o ID, que não muda ao editar o texto.
    const raw = node.parent instanceof Y.XmlElement ? node.parent.getAttribute("id") : undefined;
    const id = typeof raw === "string" ? raw : "";
    if (id) blocks.push({ id, text: trimmed.length > BLOCK_TEXT ? `${trimmed.slice(0, BLOCK_TEXT)}…` : trimmed });
    if (node.nodeName === "heading") {
      headings.push(trimmed);
      headingIds.push(id);
    }
  };
  for (const node of fragment.toArray() as XmlNode[]) visit(node);
  return { lines, headings, headingIds, blocks, tags, links };
}

function readLink(element: Y.XmlElement): LinkRef {
  const target = element.getAttribute("target");
  const name = element.getAttribute("name");
  const heading = element.getAttribute("heading");
  const label = typeof name === "string" ? name : "";
  const extra = typeof heading === "string" && heading !== "" ? { heading } : {};
  return typeof target === "string" && target !== "" ? { target, name: label, ...extra } : { name: label, ...extra };
}

/** Todos os wikilinks do fragmento, onde quer que estejam. */
function* wikilinks(node: Y.XmlFragment | Y.XmlElement): Generator<Y.XmlElement> {
  for (const child of node.toArray() as XmlNode[]) {
    if (!isElement(child)) continue;
    if (child.nodeName === WIKILINK_TYPE || child.nodeName === EMBED_TYPE) yield child;
    else yield* wikilinks(child);
  }
}

/**
 * Um documento foi renomeado: links pendentes (sem ID) com o nome antigo
 * passam a guardar o ID dele e o nome novo. Numa transação; retorna quantos.
 */
export function renameLinks(fragment: Y.XmlFragment, rename: { id: string; from: string; to: string }): number {
  const fold = (s: string) => s.normalize("NFC").trim().toLocaleLowerCase("pt-BR");
  const old = fold(rename.from);
  const matches = [...wikilinks(fragment)].filter((el) => {
    const target = el.getAttribute("target");
    const name = el.getAttribute("name");
    return (typeof target !== "string" || target === "") && typeof name === "string" && fold(name) === old;
  });
  if (matches.length === 0) return 0;
  const apply = () => {
    for (const el of matches) {
      el.setAttribute("target", rename.id);
      el.setAttribute("name", rename.to);
    }
  };
  if (fragment.doc) fragment.doc.transact(apply);
  else apply();
  return matches.length;
}

/**
 * Um título renomeado (ADR-045): links com o título antigo que apontam para o
 * documento dele passam a ter o novo. Numa transação; retorna quantos.
 */
export function renameHeadingLinks(fragment: Y.XmlFragment, rename: HeadingRename): number {
  const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").trim();
  const old = fold(rename.from);
  const matches = [...wikilinks(fragment)].filter((el) => {
    const link = readLink(el);
    return link.heading !== undefined && fold(link.heading) === old && rename.matches(link);
  });
  if (matches.length === 0) return 0;
  const apply = () => {
    for (const el of matches) el.setAttribute("heading", rename.to);
  };
  if (fragment.doc) fragment.doc.transact(apply);
  else apply();
  return matches.length;
}

/**
 * Faz os links que apontam para `from` apontarem para `to`, direto no Yjs,
 * sem abrir o editor. Numa só transação. Retorna quantos mudaram.
 */
export function retargetLinks(fragment: Y.XmlFragment, from: string, to: string): number {
  const matches = [...wikilinks(fragment)].filter((el) => el.getAttribute("target") === from);
  if (matches.length === 0) return 0;
  const apply = () => {
    for (const el of matches) el.setAttribute("target", to);
  };
  if (fragment.doc) fragment.doc.transact(apply);
  else apply();
  return matches.length;
}
