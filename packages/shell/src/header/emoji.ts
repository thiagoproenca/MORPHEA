import { fold } from "../knowledge/search-index";

export interface Emoji {
  readonly emoji: string;
  /** Nome em português e palavras-chave, sem acento, para a busca. */
  readonly words: string;
  readonly label: string;
}

export interface EmojiGroup {
  readonly name: string;
  readonly emojis: readonly Emoji[];
}

let loading: Promise<readonly EmojiGroup[]> | null = null;

/**
 * Emojis com nomes em português (emojibase, MIT, a partir do CLDR). Os dados
 * têm ~600 KB: carregados só quando o seletor abre, num arquivo à parte.
 */
export function loadEmojis(): Promise<readonly EmojiGroup[]> {
  loading ??= Promise.all([import("emojibase-data/pt/compact.json"), import("emojibase-data/pt/messages.json")]).then(
    ([data, messages]) => {
      const list = (data as { default: CompactEmoji[] }).default;
      const groups = (messages as { default: { groups: { order: number; message: string }[] } }).default.groups;
      const byGroup = new Map<number, Emoji[]>();
      for (const e of list) {
        // Grupo 2 são os componentes (tons de pele, cabelos), que não aparecem sozinhos.
        if (e.group === undefined || e.group === 2) continue;
        const words = fold([e.label, ...(e.tags ?? [])].join(" "));
        let bucket = byGroup.get(e.group);
        if (!bucket) byGroup.set(e.group, (bucket = []));
        bucket.push({ emoji: e.unicode, label: e.label, words });
      }
      return groups
        .filter((g) => byGroup.has(g.order))
        .map((g) => ({ name: g.message.charAt(0).toUpperCase() + g.message.slice(1), emojis: byGroup.get(g.order) ?? [] }));
    },
  );
  return loading;
}

interface CompactEmoji {
  readonly unicode: string;
  readonly label: string;
  readonly group?: number;
  readonly tags?: readonly string[];
}

/** Emojis cujo nome ou palavra-chave começa com cada termo da busca. */
export function filterEmojis(groups: readonly EmojiGroup[], query: string, limit = 120): Emoji[] {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  const out: Emoji[] = [];
  for (const group of groups) {
    for (const e of group.emojis) {
      if (terms.every((t) => e.words.split(" ").some((w) => w.startsWith(t)))) out.push(e);
      if (out.length >= limit) return out;
    }
  }
  return out;
}
