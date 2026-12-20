import type { Unsubscribe } from "../events";
import type { SettingDefinition } from "../settings/schema";
import type { Settings } from "../settings/settings";
import type { ThemePackage } from "./theme-package";
import { BUILT_IN_COLORS, cssVar, TOKEN_NAMES, type ColorScheme, type TokenName, type TokenValues } from "./tokens";

export type ThemeSetting = "system" | ColorScheme;
export type Density = "compact" | "normal" | "comfortable";

const FONT_NAME = /^[\p{L}\p{N} _-]{1,100}$/u;

/** Configurações de aparência do núcleo. Todas valem por usuário e por Space. */
export const APPEARANCE_SETTINGS: readonly SettingDefinition[] = [
  {
    id: "appearance.theme",
    title: "Tema",
    description: "Claro, escuro ou seguir o sistema.",
    schema: {
      type: "enum",
      default: "system",
      options: ["system", "light", "dark"],
      optionLabels: { system: "Seguir o sistema", light: "Claro", dark: "Escuro" },
    },
  },
  {
    id: "appearance.communityTheme",
    title: "Tema instalado",
    description: "ID de um tema da comunidade. Vazio usa o tema padrão.",
    schema: { type: "string", default: "", maxLength: 100 },
  },
  {
    id: "appearance.accentColor",
    title: "Cor de destaque",
    description: "Cor de botões, seleção, links e itens ativos.",
    schema: { type: "color", default: "#7c5cff" },
  },
  {
    id: "appearance.density",
    title: "Densidade",
    description: "Espaço entre linhas e itens da interface.",
    schema: {
      type: "enum",
      default: "normal",
      options: ["compact", "normal", "comfortable"],
      optionLabels: { compact: "Compacta", normal: "Normal", comfortable: "Confortável" },
    },
  },
  {
    id: "appearance.uiFontSize",
    title: "Tamanho do texto da interface",
    schema: { type: "number", default: 13, min: 10, max: 20, integer: true },
  },
  {
    id: "editor.fontSize",
    title: "Tamanho do texto dos documentos",
    section: "editor",
    schema: { type: "number", default: 16, min: 10, max: 32, integer: true },
  },
  {
    id: "appearance.fontUi",
    title: "Fonte da interface",
    schema: { type: "string", default: "Inter", maxLength: 100 },
  },
  {
    id: "appearance.fontText",
    title: "Fonte dos documentos",
    schema: { type: "string", default: "Inter", maxLength: 100 },
  },
  {
    id: "appearance.fontMono",
    title: "Fonte de código",
    schema: { type: "string", default: "JetBrains Mono", maxLength: 100 },
  },
  {
    id: "appearance.cssSnippets",
    title: "Snippets CSS ativos",
    description: "Arquivos de .morphea/snippets aplicados sobre o tema.",
    schema: { type: "string-list", default: [], maxItems: 100 },
    scopes: ["space"],
  },
];

export function registerAppearanceSettings(settings: Settings): Unsubscribe {
  const stops = APPEARANCE_SETTINGS.map((d) => settings.register(d));
  return () => stops.forEach((stop) => stop());
}

/**
 * Tela de boas-vindas (Direção visual): aparece enquanto o usuário não escolheu
 * um tema. Até lá o app segue o sistema. Escolher "seguir o sistema" também conta.
 */
export function needsThemeChoice(settings: Settings): boolean {
  return !settings.has("appearance.theme", "user");
}

export function resolveColorScheme(theme: ThemeSetting, systemPrefersDark: boolean): ColorScheme {
  if (theme === "system") return systemPrefersDark ? "dark" : "light";
  return theme;
}

export interface AppearanceInput {
  scheme: ColorScheme;
  accentColor: string;
  density: Density;
  uiFontSize: number;
  textFontSize: number;
  fonts: { ui: string; text: string; mono: string };
  /** Tema da comunidade ativo, já validado. */
  theme?: ThemePackage;
}

/** Lê das configurações tudo o que a aparência precisa. */
export function appearanceFromSettings(
  settings: Settings,
  systemPrefersDark: boolean,
  findTheme: (id: string) => ThemePackage | undefined = () => undefined,
): AppearanceInput {
  const requested = resolveColorScheme(settings.get<ThemeSetting>("appearance.theme"), systemPrefersDark);
  const themeId = settings.get<string>("appearance.communityTheme");
  const theme = themeId ? findTheme(themeId) : undefined;
  // Tema que só tem um modo vale nesse modo, mesmo que o pedido seja o outro.
  const scheme = theme && !theme.modes.includes(requested) ? (theme.modes[0] as ColorScheme) : requested;
  const input: AppearanceInput = {
    scheme,
    accentColor: settings.get("appearance.accentColor"),
    density: settings.get("appearance.density"),
    uiFontSize: settings.get("appearance.uiFontSize"),
    textFontSize: settings.get("editor.fontSize"),
    fonts: {
      ui: settings.get("appearance.fontUi"),
      text: settings.get("appearance.fontText"),
      mono: settings.get("appearance.fontMono"),
    },
  };
  if (theme) input.theme = theme;
  return input;
}

const DENSITY: Record<Density, { row: number; tab: number; bar: number }> = {
  compact: { row: 22, tab: 30, bar: 28 },
  normal: { row: 26, tab: 34, bar: 32 },
  comfortable: { row: 30, tab: 38, bar: 36 },
};

/** Valores de todos os tokens para uma aparência. Função pura: mesma entrada, mesma saída. */
export function computeTokens(input: AppearanceInput): TokenValues {
  const base = BUILT_IN_COLORS[input.scheme];
  const accent = input.accentColor;
  const d = DENSITY[input.density];
  const tokens: TokenValues = {
    ...base,
    accent,
    "accent-hover": `color-mix(in srgb, ${accent} 85%, ${input.scheme === "dark" ? "white" : "black"})`,
    "accent-subtle": `color-mix(in srgb, ${accent} 16%, transparent)`,
    "text-on-accent": readableOn(accent),
    "focus-ring": accent,
    selection: `color-mix(in srgb, ${accent} 30%, transparent)`,
    space: accent,
    "font-ui": fontStack(input.fonts.ui, "system-ui, sans-serif"),
    "font-text": fontStack(input.fonts.text, "system-ui, sans-serif"),
    "font-mono": fontStack(input.fonts.mono, "ui-monospace, monospace"),
    "font-size-ui": `${input.uiFontSize}px`,
    "font-size-small": `${Math.max(10, input.uiFontSize - 2)}px`,
    "font-size-text": `${input.textFontSize}px`,
    "space-1": "4px",
    "space-2": "8px",
    "space-3": "12px",
    "space-4": "16px",
    "space-6": "24px",
    "space-8": "32px",
    "size-row": `${d.row}px`,
    "size-tab": `${d.tab}px`,
    "size-bar": `${d.bar}px`,
    "radius-fixed": "0",
    "duration-fast": "120ms",
  };
  const overrides = input.theme?.tokens[input.scheme] ?? {};
  for (const [name, value] of Object.entries(overrides)) {
    if (value !== undefined) tokens[name as TokenName] = value;
  }
  return tokens;
}

/** Bloco CSS com as variáveis: `:root { --mo-bg-editor: #18181b; … }`. */
export function tokensToCss(tokens: TokenValues, selector = ":root"): string {
  const lines = TOKEN_NAMES.map((name) => `  ${cssVar(name)}: ${tokens[name]};`);
  return `${selector} {\n${lines.join("\n")}\n}\n`;
}

function fontStack(name: string, fallback: string): string {
  // Nome fora do padrão (JSON editado à mão) cai no padrão do sistema em vez de injetar CSS.
  // A versão variável empacotada com o app ("Inter Variable") vem antes da instalada no sistema.
  return FONT_NAME.test(name) ? `"${name} Variable", "${name}", ${fallback}` : fallback;
}

/** Branco ou quase preto, o que tiver mais contraste sobre a cor. */
export function readableOn(hex: string): string {
  const dark = "#111114";
  return contrastRatio(hex, "#ffffff") >= contrastRatio(hex, dark) ? "#ffffff" : dark;
}

/** Contraste WCAG 2 entre duas cores hexadecimais (1 a 21). */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function luminance(hex: string): number {
  const full = hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex;
  const channels = [1, 3, 5].map((i) => Number.parseInt(full.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
