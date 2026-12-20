/**
 * Ícone de um item da árvore (ADR-038): um emoji ou um ícone Lucide, gravado
 * como texto com prefixo para que um tipo novo (imagem própria, depois dos
 * anexos) caiba sem migração.
 */
export type ItemIcon = { readonly kind: "emoji"; readonly value: string } | { readonly kind: "lucide"; readonly value: string };

const LUCIDE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function parseIcon(icon: string | undefined): ItemIcon | null {
  if (!icon) return null;
  if (icon.startsWith("emoji:")) {
    const value = icon.slice(6);
    // Um emoji pode ter vários pontos de código (tons de pele, famílias, bandeiras).
    return value !== "" && value.length <= 32 && !/\s/u.test(value) ? { kind: "emoji", value } : null;
  }
  if (icon.startsWith("lucide:")) {
    const value = icon.slice(7);
    return LUCIDE.test(value) && value.length <= 64 ? { kind: "lucide", value } : null;
  }
  return null;
}

/** Capa válida: anexo do Space ou cor da galeria (ADR-040). */
export function isValidCover(cover: string): boolean {
  return /^asset:[0-9a-f]{64}$/.test(cover) || /^color:[a-z0-9-]{1,32}$/.test(cover);
}

export function isValidIcon(icon: string): boolean {
  return parseIcon(icon) !== null;
}

export function formatIcon(icon: ItemIcon): string {
  return `${icon.kind}:${icon.value}`;
}
