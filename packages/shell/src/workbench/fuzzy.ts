/**
 * Busca aproximada da paleta: as letras digitadas precisam aparecer em ordem.
 * Pontua mais começo de palavra e letras seguidas. Ignora acentos e maiúsculas.
 */

export interface FuzzyMatch {
  readonly score: number;
  /** Posições casadas no texto original, para destacar. */
  readonly positions: readonly number[];
}

export function normalizeForSearch(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const q = normalizeForSearch(query.trim());
  if (q === "") return { score: 0, positions: [] };
  const t = normalizeForSearch(text);
  // Mesma quantidade de caracteres depois de normalizar (NFD tira só as marcas).
  const positions: number[] = [];
  let score = 0;
  let from = 0;
  let previous = -2;
  for (const ch of q) {
    if (ch === " ") continue;
    const index = t.indexOf(ch, from);
    if (index < 0) return null;
    positions.push(index);
    const startOfWord = index === 0 || /[\s\-_./:›]/.test(t[index - 1] ?? "");
    score += 1 + (startOfWord ? 4 : 0) + (index === previous + 1 ? 3 : 0);
    previous = index;
    from = index + 1;
  }
  // Textos mais curtos vencem em empate.
  return { score: score - t.length * 0.01, positions };
}

/** Filtra e ordena itens pelo melhor casamento. Sem busca, mantém a ordem. */
export function rankBy<T>(items: readonly T[], query: string, text: (item: T) => string): { item: T; match: FuzzyMatch }[] {
  const out: { item: T; match: FuzzyMatch }[] = [];
  for (const item of items) {
    const match = fuzzyMatch(query, text(item));
    if (match) out.push({ item, match });
  }
  if (query.trim() !== "") out.sort((a, b) => b.match.score - a.match.score);
  return out;
}
