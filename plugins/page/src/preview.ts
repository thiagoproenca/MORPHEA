import type { EmbedContext, EditorInstance, LinkRef, Y } from "@morphea/plugin-api";
import { EMBED_TYPE, WEB_EMBED_TYPE } from "./keys-embed";
import { parseWebUrl, siteOf } from "./providers";
import { FRAGMENT_KEY, WIKILINK_TYPE } from "./keys";
import { fold } from "./link-menu";

/**
 * Página embutida em outra (ADR-041): desenha os blocos só para leitura,
 * direto do Yjs, sem montar um segundo editor. Com `heading`, só a seção:
 * do título até o próximo de nível igual ou maior. Acompanha as edições.
 */
export function mountPageEmbed(container: HTMLElement, context: EmbedContext): EditorInstance {
  const doc = container.ownerDocument;
  const root = doc.createElement("div");
  root.className = "mo-page-embed";
  container.append(root);
  const fragment = context.doc.getXmlFragment(FRAGMENT_KEY);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const render = () => {
    const blocks = sectionOf(topLevel(fragment), context.heading);
    root.replaceChildren();
    if (blocks === null) {
      root.append(note(doc, `Não há o título “${context.heading}” nesta página.`));
      return;
    }
    if (blocks.length === 0) {
      root.append(note(doc, "Página vazia."));
      return;
    }
    new Renderer(doc, context).blocks(blocks, root);
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(render, 150);
  };
  render();
  fragment.observeDeep(schedule);
  return {
    dispose: () => {
      clearTimeout(timer);
      fragment.unobserveDeep(schedule);
      root.remove();
    },
  };
}

type XmlNode = Y.XmlElement | Y.XmlText | Y.XmlHook;

function isElement(node: unknown): node is Y.XmlElement {
  return typeof node === "object" && node !== null && "nodeName" in node && "toArray" in node;
}
function isText(node: unknown): node is Y.XmlText {
  return typeof node === "object" && node !== null && "toDelta" in node && !("nodeName" in node);
}

/** Os blocos do primeiro nível (cada `blockContainer` da raiz). */
function topLevel(fragment: Y.XmlFragment): Y.XmlElement[] {
  const out: Y.XmlElement[] = [];
  for (const group of fragment.toArray() as XmlNode[]) {
    if (!isElement(group) || group.nodeName !== "blockGroup") continue;
    for (const c of group.toArray() as XmlNode[]) if (isElement(c) && c.nodeName === "blockContainer") out.push(c);
  }
  return out;
}

function contentOf(container: Y.XmlElement): Y.XmlElement | undefined {
  return (container.toArray() as XmlNode[]).find((c): c is Y.XmlElement => isElement(c) && c.nodeName !== "blockGroup");
}

function childrenOf(container: Y.XmlElement): Y.XmlElement[] {
  const group = (container.toArray() as XmlNode[]).find((c): c is Y.XmlElement => isElement(c) && c.nodeName === "blockGroup");
  return group ? (group.toArray() as XmlNode[]).filter((c): c is Y.XmlElement => isElement(c) && c.nodeName === "blockContainer") : [];
}

function plainText(el: Y.XmlElement): string {
  let text = "";
  for (const c of el.toArray() as XmlNode[]) {
    if (isText(c)) text += (c.toDelta() as { insert?: unknown }[]).map((op) => (typeof op.insert === "string" ? op.insert : "")).join("");
    else if (isElement(c) && c.nodeName === WIKILINK_TYPE) text += String(c.getAttribute("name") ?? "");
  }
  return text;
}

function levelOf(el: Y.XmlElement): number {
  return Math.min(6, Math.max(1, Number(el.getAttribute("level")) || 1));
}

/** A seção de um título; `null` se o título não existe. Sem título, tudo. */
export function sectionOf(blocks: Y.XmlElement[], heading: string | undefined): Y.XmlElement[] | null {
  if (!heading) return blocks;
  const wanted = fold(heading);
  const start = blocks.findIndex((b) => {
    const c = contentOf(b);
    return c?.nodeName === "heading" && fold(plainText(c)) === wanted;
  });
  if (start < 0) return null;
  const level = levelOf(contentOf(blocks[start] as Y.XmlElement) as Y.XmlElement);
  let end = start + 1;
  while (end < blocks.length) {
    const c = contentOf(blocks[end] as Y.XmlElement);
    if (c?.nodeName === "heading" && levelOf(c) <= level) break;
    end++;
  }
  return blocks.slice(start, end);
}

function note(doc: Document, text: string): HTMLElement {
  const p = doc.createElement("p");
  p.className = "mo-embed-message";
  p.textContent = text;
  return p;
}

const LIST_TAG: Record<string, "ul" | "ol"> = {
  bulletListItem: "ul",
  toggleListItem: "ul",
  checkListItem: "ul",
  numberedListItem: "ol",
};

class Renderer {
  constructor(
    private readonly doc: Document,
    private readonly context: EmbedContext,
  ) {}

  blocks(containers: Y.XmlElement[], into: HTMLElement): void {
    let list: HTMLElement | null = null;
    let listType = "";
    for (const container of containers) {
      const content = contentOf(container);
      if (!content) continue;
      const tag = LIST_TAG[content.nodeName];
      if (tag) {
        if (!list || listType !== tag) {
          list = this.doc.createElement(tag);
          listType = tag;
          into.append(list);
        }
        const li = this.doc.createElement("li");
        if (content.nodeName === "checkListItem") {
          const box = this.doc.createElement("input");
          box.type = "checkbox";
          box.disabled = true;
          box.checked = String(content.getAttribute("checked")) === "true";
          li.append(box, " ");
          li.style.listStyle = "none";
        }
        this.inline(content, li);
        const kids = childrenOf(container);
        if (kids.length) this.blocks(kids, li);
        list.append(li);
        continue;
      }
      list = null;
      const el = this.block(content);
      if (el) into.append(el);
      const kids = childrenOf(container);
      if (kids.length) {
        const nested = this.doc.createElement("div");
        nested.style.paddingLeft = "1.5em";
        this.blocks(kids, nested);
        into.append(nested);
      }
    }
  }

  private block(el: Y.XmlElement): HTMLElement | null {
    const d = this.doc;
    switch (el.nodeName) {
      case "heading": {
        const h = d.createElement(`h${levelOf(el)}`);
        this.inline(el, h);
        return h;
      }
      case "quote": {
        const q = d.createElement("blockquote");
        this.inline(el, q);
        return q;
      }
      case "codeBlock": {
        const pre = d.createElement("pre");
        pre.textContent = plainText(el);
        return pre;
      }
      case "divider":
        return d.createElement("hr");
      case "table": {
        const table = d.createElement("table");
        for (const row of (el.toArray() as XmlNode[]).filter(isElement)) {
          const tr = d.createElement("tr");
          for (const cell of (row.toArray() as XmlNode[]).filter(isElement)) {
            const td = d.createElement("td");
            for (const p of (cell.toArray() as XmlNode[]).filter(isElement)) this.inline(p, td);
            tr.append(td);
          }
          table.append(tr);
        }
        return table;
      }
      case "image":
      case "video":
      case "audio":
      case "file":
        return this.media(el);
      case WEB_EMBED_TYPE: {
        // Dentro de um embed, site de fora vira só o link (sem quadro no quadro).
        const url = parseWebUrl(String(el.getAttribute("url") ?? ""));
        if (!url) return null;
        const p = d.createElement("p");
        const a = d.createElement("a");
        a.href = url.href;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = `🌐 ${siteOf(url)}`;
        a.addEventListener("click", (e) => {
          if (!this.context.workspace.openExternal) return;
          e.preventDefault();
          this.context.workspace.openExternal(url.href);
        });
        p.append(a);
        return p;
      }
      case EMBED_TYPE: {
        // Embed dentro de embed vira link: sem laços nem cascatas.
        const p = d.createElement("p");
        p.append(this.link(linkOf(el), "", true));
        return p;
      }
      default: {
        const p = d.createElement("p");
        this.inline(el, p);
        return p;
      }
    }
  }

  private media(el: Y.XmlElement): HTMLElement | null {
    const d = this.doc;
    const url = String(el.getAttribute("url") ?? "");
    const name = String(el.getAttribute("name") ?? "") || url;
    if (!url) return null;
    const figure = d.createElement("figure");
    const resolve = (set: (src: string) => void) => {
      if (url.startsWith("asset:")) void this.context.assets?.url(url).then(set, () => undefined);
      else set(url);
    };
    if (el.nodeName === "image") {
      const img = d.createElement("img");
      img.alt = String(el.getAttribute("caption") ?? "") || name;
      resolve((src) => (img.src = src));
      figure.append(img);
    } else if (el.nodeName === "video" || el.nodeName === "audio") {
      const media = d.createElement(el.nodeName);
      media.controls = true;
      resolve((src) => (media.src = src));
      figure.append(media);
    } else {
      const span = d.createElement("span");
      span.textContent = `📎 ${name}`;
      figure.append(span);
    }
    const caption = String(el.getAttribute("caption") ?? "");
    if (caption) {
      const fc = d.createElement("figcaption");
      fc.textContent = caption;
      figure.append(fc);
    }
    return figure;
  }

  private inline(el: Y.XmlElement, into: HTMLElement): void {
    const d = this.doc;
    for (const child of el.toArray() as XmlNode[]) {
      if (isText(child)) {
        for (const op of child.toDelta() as { insert?: unknown; attributes?: Record<string, unknown> }[]) {
          if (typeof op.insert !== "string") continue;
          let node: Node = d.createTextNode(op.insert);
          const a = op.attributes ?? {};
          const wrap = (tag: string) => {
            const w = d.createElement(tag);
            w.append(node);
            node = w;
          };
          if (a.code) wrap("code");
          if (a.bold) wrap("strong");
          if (a.italic) wrap("em");
          if (a.strike) wrap("s");
          if (a.underline) wrap("u");
          const href = typeof a.link === "object" && a.link ? (a.link as { href?: unknown }).href : undefined;
          if (typeof href === "string" && /^https?:/i.test(href)) {
            const link = d.createElement("a");
            link.href = href;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.append(node);
            node = link;
          }
          into.append(node);
        }
      } else if (isElement(child) && child.nodeName === WIKILINK_TYPE) {
        into.append(this.link(linkOf(child), String(child.getAttribute("alias") ?? ""), false));
      }
    }
  }

  private link(link: LinkRef, alias: string, embed: boolean): HTMLElement {
    const d = this.doc;
    const ws = this.context.workspace;
    const here = !link.target && !link.name;
    const resolved = here ? { status: "ok", name: this.context.node.name } : ws.resolveLink(link);
    const name = here ? "" : resolved.status === "ok" ? resolved.name : link.name;
    const label = alias || (link.heading ? `${name ? `${name} › ` : ""}${link.heading}` : name);
    const a = d.createElement("span");
    a.className = "mo-wikilink";
    a.dataset.status = resolved.status;
    a.setAttribute("role", "link");
    a.textContent = embed ? `![[${label}]]` : label;
    // `[[#Título]]` de dentro do embed aponta para a página embutida.
    const follow: LinkRef = here ? { target: this.context.node.id, name: this.context.node.name, heading: link.heading ?? "" } : link;
    a.addEventListener("click", () => void ws.followLink(follow, this.context.node));
    return a;
  }
}

export function linkOf(el: Y.XmlElement): LinkRef {
  const target = String(el.getAttribute("target") ?? "");
  const name = String(el.getAttribute("name") ?? "");
  const heading = String(el.getAttribute("heading") ?? "");
  return { ...(target ? { target } : {}), name, ...(heading ? { heading } : {}) };
}
