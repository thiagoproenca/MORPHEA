import { isTokenName, TOKENS, type ColorScheme, type ThemableToken } from "./tokens";

/**
 * Tema da comunidade: um pacote de tokens e CSS, sem código (ADR-016).
 *
 * Sem código não basta para ser seguro. CSS consegue fazer o navegador buscar
 * coisas na rede (`url()`, `@import`, `image-set()`), e com seletores de
 * atributo isso vaza o que se digita num campo para um servidor de fora. Por
 * isso tema e snippet só podem usar recursos embutidos (`data:`); o resto é
 * recusado antes de aplicar. Uma política de segurança de conteúdo (CSP) no
 * app reforça a mesma regra.
 */
export interface ThemePackage {
  /** "autor.nome", ex.: "thiago.noturno". */
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly author?: string;
  /** Modos que o tema oferece. */
  readonly modes: readonly ColorScheme[];
  /** Tokens sobrepostos por modo. Ausentes ficam com o valor embutido. */
  readonly tokens: Partial<Record<ColorScheme, Partial<Record<ThemableToken, string>>>>;
  /** CSS extra, aplicado depois dos tokens. */
  readonly css?: string;
}

const THEME_ID = /^[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9-]*$/;
const VERSION = /^\d+\.\d+\.\d+$/;
const MAX_VALUE = 200;
const MAX_CSS = 200_000;

export type ThemeCheck = { ok: true; theme: ThemePackage } | { ok: false; problems: string[] };

/** Valida um tema lido de `theme.json` (+ `theme.css`). */
export function checkThemePackage(data: unknown): ThemeCheck {
  const problems: string[] = [];
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return { ok: false, problems: ["theme.json precisa ser um objeto"] };
  }
  const t = data as Record<string, unknown>;
  if (typeof t.id !== "string" || !THEME_ID.test(t.id)) problems.push('id deve ser "autor.nome" em minúsculas');
  if (typeof t.name !== "string" || t.name.trim() === "" || t.name.length > 80) problems.push("name obrigatório (até 80)");
  if (typeof t.version !== "string" || !VERSION.test(t.version)) problems.push("version deve ser como 1.0.0");
  if (t.author !== undefined && typeof t.author !== "string") problems.push("author deve ser texto");
  const modes = t.modes;
  if (
    !Array.isArray(modes) ||
    modes.length === 0 ||
    modes.some((m) => m !== "light" && m !== "dark") ||
    new Set(modes).size !== modes.length
  ) {
    problems.push('modes deve listar "light" e/ou "dark"');
  }
  const tokens = t.tokens ?? {};
  if (typeof tokens !== "object" || tokens === null || Array.isArray(tokens)) {
    problems.push("tokens deve ser um objeto por modo");
  } else {
    for (const [mode, values] of Object.entries(tokens)) {
      if (mode !== "light" && mode !== "dark") {
        problems.push(`modo desconhecido em tokens: ${mode}`);
        continue;
      }
      if (typeof values !== "object" || values === null || Array.isArray(values)) {
        problems.push(`tokens.${mode} deve ser um objeto`);
        continue;
      }
      for (const [name, value] of Object.entries(values)) {
        if (!isTokenName(name)) problems.push(`token desconhecido: ${name}`);
        else if (!TOKENS[name].themable) problems.push(`token ${name} não pode ser mudado por tema`);
        else if (typeof value !== "string") problems.push(`tokens.${mode}.${name} deve ser texto`);
        else problems.push(...checkTokenValue(value).map((p) => `tokens.${mode}.${name}: ${p}`));
      }
    }
  }
  if (t.css !== undefined) {
    if (typeof t.css !== "string") problems.push("css deve ser texto");
    else problems.push(...checkCss(t.css).map((p) => `css: ${p}`));
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, theme: t as unknown as ThemePackage };
}

/** Valor de um token: uma expressão CSS curta, sem sair da declaração nem buscar nada na rede. */
export function checkTokenValue(value: string): string[] {
  if (value.length === 0 || value.length > MAX_VALUE) return [`valor vazio ou com mais de ${MAX_VALUE} caracteres`];
  if (/[;{}<>\\]/.test(value)) return ["valor não pode ter ; { } < > nem \\"];
  return checkCss(value);
}

/**
 * Problemas de um CSS de tema ou snippet. Recusa tudo o que busca recursos fora
 * do próprio CSS. Escapes CSS (`u\72l(`) são decodificados antes da verificação.
 */
export function checkCss(css: string): string[] {
  if (css.length > MAX_CSS) return [`CSS com mais de ${MAX_CSS} caracteres`];
  const text = decodeEscapes(css.replace(/\/\*[\s\S]*?\*\//g, " ")).toLowerCase();
  const problems: string[] = [];
  if (text.includes("@import")) problems.push("@import não é permitido");
  if (/(^|[^a-z-])(-webkit-)?image-set\s*\(/.test(text)) problems.push("image-set() não é permitido");
  if (/(^|[^a-z-])src\s*\(/.test(text)) problems.push("src() não é permitido");
  for (const match of text.matchAll(/url\s*\(\s*(["']?)\s*([^"')\s]*)/g)) {
    const target = match[2] ?? "";
    if (!target.startsWith("data:")) problems.push(`url(${target || "…"}) não é permitido; use data:`);
  }
  return [...new Set(problems)];
}

function decodeEscapes(css: string): string {
  return css
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "\uFFFD";
    })
    .replace(/\\([^\n])/g, "$1");
}
