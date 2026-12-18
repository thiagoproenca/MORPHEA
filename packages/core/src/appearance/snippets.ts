import type { SpaceStore } from "../storage/space-store";
import { checkCss } from "./theme-package";

/** Pasta dos snippets CSS do Space, como no Obsidian. */
export const SNIPPETS_DIR = ".morphea/snippets/";

export interface CssSnippet {
  /** Nome do arquivo sem `.css`. */
  readonly name: string;
  /** CSS a aplicar; vazio quando recusado ou ausente. */
  readonly css: string;
  /** Motivos da recusa; vazio quando o snippet é aplicado. */
  readonly problems: readonly string[];
}

/** Snippets disponíveis na pasta do Space. */
export async function listCssSnippets(store: SpaceStore): Promise<string[]> {
  return (await store.list(SNIPPETS_DIR))
    .filter((p) => p.endsWith(".css") && !p.slice(SNIPPETS_DIR.length).includes("/"))
    .map((p) => p.slice(SNIPPETS_DIR.length, -".css".length));
}

/**
 * Lê os snippets ativos (`appearance.cssSnippets`), na ordem da configuração.
 * Snippet que busca algo na rede é recusado inteiro, com o motivo.
 */
export async function loadCssSnippets(store: SpaceStore, names: readonly string[]): Promise<CssSnippet[]> {
  const out: CssSnippet[] = [];
  for (const name of names) {
    let bytes: Uint8Array | null = null;
    try {
      bytes = await store.read(`${SNIPPETS_DIR}${name}.css`);
    } catch {
      out.push({ name, css: "", problems: ["nome de arquivo inválido"] });
      continue;
    }
    if (!bytes) {
      out.push({ name, css: "", problems: ["arquivo não encontrado"] });
      continue;
    }
    const css = new TextDecoder().decode(bytes);
    const problems = checkCss(css);
    out.push({ name, css: problems.length > 0 ? "" : css, problems });
  }
  return out;
}
