import { findTags, type LinkRef } from "@morphea/plugin-api";

/**
 * Um `[[Nome]]`, `[[Nome|texto]]`, `[[Nome#Título]]` ou `[[#Título]]` (um
 * título desta Nota) dentro do texto puro.
 */
export interface TextLink extends LinkRef {
  /** Posição do primeiro `[` e logo depois do último `]`. */
  readonly start: number;
  readonly end: number;
  /** Texto depois do `|`, se houver. */
  readonly alias?: string;
}

// Sem quebra de linha nem colchetes dentro; o primeiro "#" separa o título (API 0.2.5).
const LINK = /\[\[([^[\]|\n]+?)(?:\|([^[\]\n]*))?\]\]/g;

/** Todos os wikilinks do texto, na ordem. */
export function findLinks(text: string): TextLink[] {
  const out: TextLink[] = [];
  for (const m of text.matchAll(LINK)) {
    const raw = m[1] ?? "";
    const hash = raw.indexOf("#");
    const name = (hash >= 0 ? raw.slice(0, hash) : raw).trim();
    const heading = hash >= 0 ? raw.slice(hash + 1).trim() : "";
    if (name === "" && heading === "") continue;
    const start = m.index ?? 0;
    const alias = m[2]?.trim();
    out.push({ name, start, end: start + m[0].length, ...(heading ? { heading } : {}), ...(alias ? { alias } : {}) });
  }
  return out;
}

/** O link que contém a posição `at` (entre os colchetes, inclusive). */
export function linkAt(text: string, at: number): TextLink | undefined {
  return findLinks(text).find((l) => at >= l.start && at <= l.end);
}

/** A `#tag` sob a posição `at` (fora de bloco de código), ou `undefined` (ADR-048). */
export function tagAt(text: string, at: number): string | undefined {
  const lineStart = text.lastIndexOf("\n", at - 1) + 1;
  const lineEnd = text.indexOf("\n", at);
  const line = text.slice(lineStart, lineEnd < 0 ? text.length : lineEnd);
  // Bloco de código: conta as cercas ``` antes desta linha.
  const fences = text.slice(0, lineStart).split("\n").filter((l) => /^\s*(```|~~~)/.test(l)).length;
  if (fences % 2 === 1) return undefined;
  return findTags(line).find((t) => at - lineStart >= t.start && at - lineStart <= t.end)?.tag;
}

function sameName(a: string, b: string): boolean {
  const fold = (s: string) => s.normalize("NFC").trim().toLocaleLowerCase("pt-BR");
  return fold(a) === fold(b);
}

/**
 * Troca `[[de]]` por `[[para]]` (e `[[de|texto]]` por `[[para|texto]]`).
 * Retorna as trocas a aplicar, do fim para o começo, para as posições não
 * mudarem enquanto se aplica.
 */
export function renameEdits(text: string, from: string, to: string): { start: number; end: number; insert: string }[] {
  return findLinks(text)
    .filter((l) => l.name !== "" && sameName(l.name, from))
    .map((l) => ({
      start: l.start,
      end: l.end,
      insert: `[[${to}${l.heading ? `#${l.heading}` : ""}${l.alias ? `|${l.alias}` : ""}]]`,
    }))
    .reverse();
}

/** `#tags` da Nota, fora de blocos de código entre ``` (ADR-048). */
export function textTags(text: string): string[] {
  const out: string[] = [];
  let code = false;
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      code = !code;
      continue;
    }
    if (!code) for (const t of findTags(line)) out.push(t.tag);
  }
  return out;
}

/**
 * Troca o título de `[[Nome#de]]` por `[[Nome#para]]` nos links que `matches`
 * aceita (ADR-045). Do fim para o começo, como `renameEdits`.
 */
export function headingRenameEdits(
  text: string,
  rename: { from: string; to: string; matches(link: LinkRef): boolean },
): { start: number; end: number; insert: string }[] {
  const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").trim();
  const old = fold(rename.from);
  return findLinks(text)
    .filter((l) => l.heading !== undefined && fold(l.heading) === old && rename.matches({ name: l.name, heading: l.heading }))
    .map((l) => ({
      start: l.start,
      end: l.end,
      insert: `[[${l.name}#${rename.to}${l.alias ? `|${l.alias}` : ""}]]`,
    }))
    .reverse();
}

/**
 * `[[` aberto e ainda não fechado logo antes do cursor: o que foi digitado
 * depois dele, para o menu de sugestões. `undefined` se não há.
 */
export function openLinkQuery(text: string, caret: number): { start: number; query: string } | undefined {
  const line = text.slice(text.lastIndexOf("\n", caret - 1) + 1, caret);
  const at = line.lastIndexOf("[[");
  if (at < 0) return undefined;
  const query = line.slice(at + 2);
  if (/[[\]]/.test(query)) return undefined;
  return { start: caret - line.length + at, query };
}

const HEADING = /^ {0,3}#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;

/**
 * Títulos da Nota: linhas que começam com `#`, como no `.md` em que ela vira
 * na exportação (ADR-037). Com a posição do fim de cada um, para ir até ele.
 */
export function textHeadings(text: string): { text: string; end: number }[] {
  const out: { text: string; end: number }[] = [];
  let at = 0;
  for (const line of text.split("\n")) {
    const m = HEADING.exec(line);
    if (m?.[1]) out.push({ text: m[1].trim(), end: at + line.length });
    at += line.length + 1;
  }
  return out;
}

/**
 * A seção de um título da Nota (ADR-041): da linha do título até o próximo de
 * nível igual ou maior. `null` se o título não existe; sem título, tudo.
 */
export function textSection(text: string, heading: string | undefined, fold: (s: string) => string): string | null {
  if (!heading) return text;
  const lines = text.split("\n");
  const levelOf = (line: string) => /^ {0,3}(#{1,6})[ \t]/.exec(line)?.[1]?.length ?? 0;
  const wanted = fold(heading);
  const start = lines.findIndex((line) => {
    const m = HEADING.exec(line);
    return !!m?.[1] && fold(m[1]) === wanted;
  });
  if (start < 0) return null;
  const level = levelOf(lines[start] as string);
  let end = start + 1;
  while (end < lines.length) {
    const l = levelOf(lines[end] as string);
    if (l > 0 && l <= level) break;
    end++;
  }
  return lines.slice(start, end).join("\n");
}
