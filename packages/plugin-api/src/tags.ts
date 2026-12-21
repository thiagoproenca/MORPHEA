/**
 * Tags no texto, como no Obsidian (ADR-048): `#` no começo de uma palavra,
 * seguido de letras, números, `_`, `-` ou `/` (tag dentro de tag, `#bd/sql`).
 * Precisa de pelo menos uma letra ou `_`/`-`: `#2024` e `#1` não são tags. O
 * `#` colado em outra palavra (`a#b`, um endereço com `#`) também não; `# `
 * com espaço é título.
 */
const TAG = /(^|[\s([{"'“«,;])#([\p{L}\p{N}_\-/]*[\p{L}_\-][\p{L}\p{N}_\-/]*)/gu;

export interface FoundTag {
  /** Sem o `#`, como foi escrita. */
  readonly tag: string;
  /** Onde começa o `#` e onde termina a tag, no texto. */
  readonly start: number;
  readonly end: number;
}

/** Tags escritas num texto, na ordem. Uma `/` no fim não conta (`#bd/`). */
export function findTags(text: string): FoundTag[] {
  const out: FoundTag[] = [];
  for (const m of text.matchAll(TAG)) {
    const tag = (m[2] ?? "").replace(/\/+$/, "");
    if (!tag || !/[\p{L}_-]/u.test(tag)) continue;
    const start = (m.index ?? 0) + (m[1] ?? "").length;
    out.push({ tag, start, end: start + 1 + tag.length });
  }
  return out;
}

/** A tag como o app compara: sem `#`, sem acento, sem maiúsculas, sem espaços nas pontas. */
export function normalizeTag(tag: string): string {
  return tag
    .trim()
    .replace(/^#+/, "")
    .replace(/\/+$/, "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR");
}

/** `tag` está sob `wanted`: a mesma, ou uma tag dentro dela (`bd/sql` está sob `bd`). */
export function tagMatches(tag: string, wanted: string): boolean {
  const t = normalizeTag(tag);
  const w = normalizeTag(wanted);
  return w !== "" && (t === w || t.startsWith(`${w}/`));
}
