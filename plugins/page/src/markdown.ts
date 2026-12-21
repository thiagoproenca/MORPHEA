import type { ExportContext, LinkRef, Y } from "@morphea/plugin-api";
import { WIKILINK_TYPE } from "./keys";
import { EMBED_TYPE, WEB_EMBED_TYPE } from "./keys-embed";
import { parseWebUrl, siteOf, webEmbed } from "./providers";
import { linkOf } from "./preview";

/**
 * Página → Markdown, lendo direto do Yjs (sem montar o BlockNote). Serve para
 * a exportação do Space e para a visão Markdown. O que o Markdown não tem
 * (cores, alinhamento, sublinhado) sai em HTML simples ou fica de fora, sem
 * perder o texto.
 */

type XmlNode = Y.XmlElement | Y.XmlText | Y.XmlHook;
type Attrs = Record<string, unknown>;

function isElement(node: unknown): node is Y.XmlElement {
  return typeof node === "object" && node !== null && "nodeName" in node && "toArray" in node;
}

function isText(node: unknown): node is Y.XmlText {
  return typeof node === "object" && node !== null && "toDelta" in node && !("nodeName" in node);
}

const LIST_TYPES = new Set(["bulletListItem", "numberedListItem", "checkListItem", "toggleListItem"]);

/** Tipos de item que formam a mesma lista no Markdown. */
function family(type: string): string {
  return type === "toggleListItem" ? "bulletListItem" : type;
}

/** Blocos cujo ID cabe no fim da própria linha. */
const INLINE_ID_TYPES = new Set(["paragraph", "heading", "bulletListItem", "toggleListItem", "numberedListItem", "checkListItem", "quote"]);

/** `[[#^id]]` desta página: os IDs dos blocos que ela aponta em si mesma. */
function selfBlockRefs(node: Y.XmlFragment | Y.XmlElement): string[] {
  const out: string[] = [];
  for (const child of node.toArray() as XmlNode[]) {
    if (!isElement(child)) continue;
    if (child.nodeName === WIKILINK_TYPE || child.nodeName === EMBED_TYPE) {
      const heading = String(child.getAttribute("heading") ?? "");
      const target = child.getAttribute("target");
      const name = child.getAttribute("name");
      if (heading.startsWith("^") && !target && !name) out.push(heading.slice(1));
    } else out.push(...selfBlockRefs(child));
  }
  return out;
}

/** Sem `linkText`, o alvo é o nome salvo no link. */
const BY_NAME: ExportContext = { linkText: (link) => link.name };

export function pageToMarkdown(fragment: Y.XmlFragment, context: ExportContext = BY_NAME): string {
  // Blocos apontados por `[[Nome#^id]]` levam ` ^id` (ADR-046): os de outros documentos e os desta.
  const refs = new Set(context.blockRefs ?? []);
  for (const id of selfBlockRefs(fragment)) refs.add(id);
  const out = new Writer(context, refs);
  for (const node of fragment.toArray() as XmlNode[]) {
    if (isElement(node) && node.nodeName === "blockGroup") out.group(node, "");
  }
  return out.result();
}

// --- Texto com marcas -------------------------------------------------------

/** Ordem em que as marcas abrem (de fora para dentro). Código fica por dentro. */
const MARKS = ["link", "bold", "italic", "strike", "underline", "code"] as const;
type Mark = (typeof MARKS)[number];

const OPEN: Record<Exclude<Mark, "link">, string> = {
  bold: "**",
  italic: "*",
  strike: "~~",
  underline: "<u>",
  code: "`",
};
const CLOSE: Record<Exclude<Mark, "link">, string> = { ...OPEN, underline: "</u>" };

interface Open {
  readonly mark: Mark;
  readonly href?: string;
  readonly fence?: string;
}

/** Barra invertida antes do que o Markdown leria como formatação. */
export function escapeText(text: string): string {
  return text.replace(/[\\`*_[\]<]/g, (c) => `\\${c}`).replace(/~~|==/g, (pair) => `\\${pair[0]}\\${pair[1]}`);
}

/** No começo de uma linha, `#`, `>`, `-`, `+` e `1.` mudariam o tipo do bloco. */
function escapeLineStart(line: string): string {
  return line.replace(/^(\s*)([#>+-]|\d+[.)])/, (_m, space: string, mark: string) =>
    mark.length > 1 ? `${space}${mark.slice(0, -1)}\\${mark.slice(-1)}` : `${space}\\${mark}`,
  );
}

function marksOf(attributes: Attrs | undefined): Map<Mark, string | undefined> {
  const marks = new Map<Mark, string | undefined>();
  for (const mark of MARKS) {
    const value = attributes?.[mark];
    if (value === undefined || value === null || value === false) continue;
    const href = mark === "link" && typeof value === "object" ? (value as { href?: unknown }).href : undefined;
    marks.set(mark, typeof href === "string" ? href : undefined);
  }
  return marks;
}

/** Crase que não aparece dentro do código, para não fechar antes da hora. */
function fenceFor(code: string, char = "`", min = 1): string {
  let longest = 0;
  for (const run of code.match(new RegExp(`${char === "`" ? "`" : "~"}+`, "g")) ?? []) longest = Math.max(longest, run.length);
  return char.repeat(Math.max(min, longest + 1));
}

class Inline {
  private text = "";
  private readonly stack: Open[] = [];

  constructor(private readonly context: ExportContext) {}

  add(insert: string, attributes: Attrs | undefined): void {
    const marks = marksOf(attributes);
    // Mantém abertas as marcas que continuam, na ordem em que abriram.
    let keep = 0;
    while (keep < this.stack.length) {
      const open = this.stack[keep] as Open;
      if (!marks.has(open.mark) || (open.mark === "link" && marks.get("link") !== open.href)) break;
      if (open.mark === "code") break; // o código guarda o texto sem escapes: fecha e reabre
      keep++;
    }
    this.closeTo(keep);
    // Espaço na borda fica fora das marcas: `** a**` não é negrito no Markdown.
    const lead = /^\s*/.exec(insert)?.[0] ?? "";
    const body = insert.slice(lead.length);
    this.text += lead;
    if (body === "") return;
    const code = marks.has("code");
    for (const mark of MARKS) {
      if (!marks.has(mark) || this.stack.some((o) => o.mark === mark)) continue;
      if (mark === "link") {
        this.text += "[";
        this.stack.push({ mark, href: marks.get("link") });
      } else if (mark === "code") {
        const fence = fenceFor(body);
        this.text += body.startsWith("`") ? `${fence} ` : fence;
        this.stack.push({ mark, fence });
      } else {
        this.text += OPEN[mark];
        this.stack.push({ mark });
      }
    }
    this.text += code ? body : escapeText(body);
  }

  link(link: LinkRef, alias: string): void {
    this.closeTo(0);
    this.text += wikilinkText(link, alias, this.context);
  }

  /** Quebra de linha dentro do bloco (Shift+Enter). */
  breakLine(indent: string): void {
    this.closeTo(0);
    this.text += `\\\n${indent}`;
  }

  done(): string {
    this.closeTo(0);
    return this.text;
  }

  private closeTo(depth: number): void {
    while (this.stack.length > depth) {
      const open = this.stack.pop() as Open;
      const trail = /\s*$/.exec(this.text)?.[0] ?? "";
      if (trail) this.text = this.text.slice(0, -trail.length);
      if (open.mark === "link") this.text += `](${(open.href ?? "").replace(/[()\s]/g, encodeURIComponent)})`;
      else if (open.mark === "code") this.text += this.text.endsWith("`") ? ` ${open.fence}` : open.fence;
      else this.text += CLOSE[open.mark];
      this.text += trail;
    }
  }
}

/**
 * `[[alvo#Título|texto]]` como o Obsidian lê. O alvo é o que o app indica
 * (nome ou caminho); quando é um caminho, o nome vai como texto visível.
 * `[[#Título]]` aponta para um título do próprio documento.
 */
function wikilinkText(link: LinkRef, alias: string, context: ExportContext): string {
  const here = !link.target && !link.name && !!link.heading;
  const target = here ? "" : context.linkText(link);
  const shown = alias || (here || target === link.name ? "" : link.name);
  return `[[${target}${link.heading ? `#${link.heading}` : ""}${shown ? `|${shown}` : ""}]]`;
}

/** Texto de um bloco com as marcas, os links e as quebras de linha. */
function inline(element: Y.XmlElement, context: ExportContext, indent: string, raw = false): string {
  const out = new Inline(context);
  let plain = "";
  for (const child of element.toArray() as XmlNode[]) {
    if (isText(child)) {
      for (const op of child.toDelta() as { insert?: unknown; attributes?: Attrs }[]) {
        if (typeof op.insert !== "string") continue;
        if (raw) {
          plain += op.insert;
          continue;
        }
        op.insert.split("\n").forEach((part, i) => {
          if (i > 0) out.breakLine(indent);
          if (part) out.add(part, op.attributes);
        });
      }
    } else if (isElement(child) && child.nodeName === WIKILINK_TYPE) {
      const target = child.getAttribute("target");
      const name = String(child.getAttribute("name") ?? "");
      const alias = String(child.getAttribute("alias") ?? "");
      const heading = String(child.getAttribute("heading") ?? "");
      const link: LinkRef = {
        ...(typeof target === "string" && target !== "" ? { target } : {}),
        name,
        ...(heading ? { heading } : {}),
      };
      if (raw) plain += wikilinkText(link, alias, context);
      else out.link(link, alias);
    }
  }
  return raw ? plain : out.done();
}

// --- Blocos -----------------------------------------------------------------

class Writer {
  /** Blocos já escritos; `tight` = colado ao anterior (itens da mesma lista). */
  private readonly parts: { text: string; tight: boolean }[] = [];

  constructor(
    private readonly context: ExportContext,
    private readonly blockRefs: ReadonlySet<string> = new Set(),
  ) {}

  result(): string {
    let text = "";
    this.parts.forEach((p, i) => {
      if (i > 0) text += p.tight ? "\n" : "\n\n";
      text += p.text;
    });
    return text === "" ? "" : `${text}\n`;
  }

  /** `underItem`: filhos de um item de lista, colados a ele. */
  group(group: Y.XmlElement, indent: string, underItem = false): void {
    let previous = "";
    let first = true;
    let number = 0;
    for (const container of group.toArray() as XmlNode[]) {
      if (!isElement(container) || container.nodeName !== "blockContainer") continue;
      const children = container.toArray() as XmlNode[];
      const content = children.find((c): c is Y.XmlElement => isElement(c) && c.nodeName !== "blockGroup");
      const nested = children.find((c): c is Y.XmlElement => isElement(c) && c.nodeName === "blockGroup");
      if (!content) continue;
      const type = content.nodeName;
      if (type === "numberedListItem") {
        const start = Number(content.getAttribute("start"));
        number = previous === "numberedListItem" ? number + 1 : Number.isInteger(start) && start > 0 ? start : 1;
      }
      // Itens seguidos do mesmo tipo de lista ficam colados; outro tipo começa outra lista.
      const tight = LIST_TYPES.has(type) && (first ? underItem : family(type) === family(previous));
      first = false;
      const before = this.parts.length;
      const marker = this.block(content, indent, tight, number);
      const id = container.getAttribute("id");
      if (typeof id === "string" && this.blockRefs.has(id) && this.parts.length > before) this.blockId(type, id, indent);
      previous = type;
      // Filhos de um item de lista ficam recuados sob ele; os de outros blocos
      // não têm como recuar sem virar código no Markdown, então seguem depois.
      if (nested) this.group(nested, marker === null ? indent : indent + " ".repeat(marker.length), marker !== null);
    }
  }

  /**
   * ` ^id` no fim da linha, como o Obsidian lê (ADR-046). Código, tabela,
   * mídia e embeds não têm uma linha de texto: o ID vai na linha de baixo.
   */
  private blockId(type: string, id: string, indent: string): void {
    const last = this.parts[this.parts.length - 1];
    if (!last) return;
    if (INLINE_ID_TYPES.has(type)) this.parts[this.parts.length - 1] = { ...last, text: `${last.text} ^${id}` };
    else this.parts.push({ text: `${indent}^${id}`, tight: false });
  }

  /** Escreve um bloco; para itens de lista, devolve o marcador (para recuar os filhos). */
  private block(el: Y.XmlElement, indent: string, tight: boolean, number: number): string | null {
    const ctx = this.context;
    const push = (text: string, isTight = false) => this.parts.push({ text, tight: isTight });
    switch (el.nodeName) {
      case "heading": {
        const level = Math.min(6, Math.max(1, Number(el.getAttribute("level")) || 1));
        const text = inline(el, ctx, indent);
        push(`${indent}${"#".repeat(level)} ${text}`);
        return null;
      }
      case "bulletListItem":
      case "toggleListItem":
      case "numberedListItem":
      case "checkListItem": {
        const marker =
          el.nodeName === "numberedListItem"
            ? `${number}. `
            : el.nodeName === "checkListItem"
              ? `- [${String(el.getAttribute("checked")) === "true" ? "x" : " "}] `
              : "- ";
        const width = el.nodeName === "checkListItem" ? "  " : " ".repeat(marker.length);
        push(`${indent}${marker}${inline(el, ctx, indent + width)}`, tight);
        return el.nodeName === "checkListItem" ? "  " : marker;
      }
      case "quote": {
        const text = inline(el, ctx, `${indent}> `);
        push(`${indent}> ${text}`);
        return null;
      }
      case "codeBlock": {
        const code = inline(el, ctx, indent, true);
        const fence = fenceFor(code, "`", 3);
        const language = String(el.getAttribute("language") ?? "");
        const body = code.split("\n").map((l) => (l ? indent + l : l)).join("\n");
        push(`${indent}${fence}${language === "text" ? "" : language}\n${body}\n${indent}${fence}`);
        return null;
      }
      case "image":
      case "video":
      case "audio":
      case "file": {
        const media = this.media(el, indent);
        if (media !== null) push(media);
        return null;
      }
      case WEB_EMBED_TYPE: {
        // ADR-042: vídeo do YouTube como o Obsidian mostra; outro embed como
        // quadro HTML (o Obsidian desenha); cartão como link comum.
        const url = parseWebUrl(String(el.getAttribute("url") ?? ""));
        if (!url) return null;
        if (el.getAttribute("mode") === "card") {
          push(`${indent}[${escapeText(siteOf(url))}](${url.href.replace(/[()\s]/g, encodeURIComponent)})`);
          return null;
        }
        const embed = webEmbed(url);
        if (embed.obsidian) push(`${indent}![](${url.href})`);
        else {
          const height = embed.aspect ? 400 : (embed.height ?? 480);
          push(`${indent}<iframe src="${embed.src.replace(/"/g, "&quot;")}" width="100%" height="${height}" style="border: 0"></iframe>`);
        }
        return null;
      }
      case EMBED_TYPE: {
        // `![[Nome#Título]]`, como o Obsidian lê (ADR-041).
        const link = linkOf(el);
        if (!link.target && !link.name && !link.heading) return null;
        push(`${indent}!${wikilinkText(link, "", this.context)}`);
        return null;
      }
      case "divider":
        push(`${indent}---`);
        return null;
      case "table":
        push(this.table(el, indent));
        return null;
      default: {
        // Parágrafo e qualquer bloco desconhecido: o texto, sem perder nada.
        const text = inline(el, ctx, indent);
        if (text.trim() === "") return null;
        push(`${indent}${escapeLineStart(text)}`);
        return null;
      }
    }
  }

  /**
   * Imagem, vídeo, áudio e arquivo (ADR-040). Anexo do Space vira
   * `![[foto.png]]` (o arquivo vai para anexos/ na exportação); um arquivo
   * qualquer, `[[relatorio.zip]]`. Endereço da web: link de Markdown comum.
   * A legenda vem na linha de baixo, em itálico.
   */
  private media(el: Y.XmlElement, indent: string): string | null {
    const url = String(el.getAttribute("url") ?? "");
    const name = String(el.getAttribute("name") ?? "");
    const caption = String(el.getAttribute("caption") ?? "");
    const embed = el.nodeName !== "file";
    let line: string;
    if (url.startsWith("asset:")) {
      const file = this.context.attachment?.(url) ?? (name || "anexo");
      line = `${embed ? "!" : ""}[[${file}]]`;
    } else if (url === "") {
      // Bloco ainda sem arquivo: fica de fora, ou só a legenda.
      return caption ? `${indent}*${escapeText(caption)}*` : null;
    } else {
      const label = escapeText(caption || name || url);
      line = `${el.nodeName === "image" ? "!" : ""}[${label}](${url.replace(/[()\s]/g, encodeURIComponent)})`;
      if (el.nodeName === "image") return `${indent}${line}`;
    }
    return caption && url.startsWith("asset:") ? `${indent}${line}\n${indent}*${escapeText(caption)}*` : `${indent}${line}`;
  }

  private table(table: Y.XmlElement, indent: string): string {
    const rows = (table.toArray() as XmlNode[]).filter(isElement).map((row) =>
      (row.toArray() as XmlNode[]).filter(isElement).map((cell) =>
        (cell.toArray() as XmlNode[])
          .filter(isElement)
          .map((p) => inline(p, this.context, "").replace(/\\\n/g, "<br>").replace(/\|/g, "\\|"))
          .join("<br>"),
      ),
    );
    const width = Math.max(1, ...rows.map((r) => r.length));
    const line = (cells: string[]) =>
      `${indent}| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
    const [head = [], ...body] = rows;
    return [line(head), `${indent}|${" --- |".repeat(width)}`, ...body.map(line)].join("\n");
  }
}
