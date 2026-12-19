import type { Y } from "@morphea/plugin-api";

export interface PageText {
  /** Uma linha por bloco com texto, na ordem do documento. */
  readonly lines: readonly string[];
  readonly headings: readonly string[];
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

/**
 * Lê o texto de uma Página direto do Yjs, sem montar o editor. Serve para a
 * busca e para o índice de wikilinks, que precisam ler muitos documentos.
 * Cada bloco de texto vira uma linha; títulos também vão para `headings`.
 */
export function pageText(fragment: Y.XmlFragment): PageText {
  const lines: string[] = [];
  const headings: string[] = [];
  const visit = (node: XmlNode): void => {
    if (!isElement(node)) return;
    let line = "";
    for (const child of node.toArray() as XmlNode[]) {
      if (isText(child)) line += plain(child);
      else visit(child);
    }
    const trimmed = line.trim();
    if (trimmed === "") return;
    lines.push(trimmed);
    if (node.nodeName === "heading") headings.push(trimmed);
  };
  for (const node of fragment.toArray() as XmlNode[]) visit(node);
  return { lines, headings };
}
