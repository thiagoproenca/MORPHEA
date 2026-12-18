/**
 * Tokens semânticos de aparência (ADR-014). Cores, espaçamentos, raios e fontes
 * vêm só daqui; nenhum componente usa valor solto. Temas e snippets apenas
 * sobrepõem tokens. Cada token vira uma variável CSS: `bg-editor` → `--mo-bg-editor`.
 *
 * A lista é contrato público, como a API de plugins: renomear um token quebra
 * temas da comunidade. Acrescentar é seguro.
 */

export type ColorScheme = "light" | "dark";

export interface TokenInfo {
  readonly description: string;
  /** Temas podem mudar. Os demais vêm de configurações ou do app. */
  readonly themable: boolean;
}

const color = (description: string) => ({ description, themable: true as const });
const fixed = (description: string) => ({ description, themable: false as const });

export const TOKENS = {
  // Superfícies
  "bg-frame": color("Moldura: Task Bar, barras laterais, Information Bar"),
  "bg-panel": color("Painéis laterais e grupos de abas inativos"),
  "bg-editor": color("Área do documento, a mais limpa da tela"),
  "bg-elevated": color("Elementos flutuantes: paleta, menus, caixa de ferramentas"),
  "bg-hover": color("Fundo ao passar o mouse"),
  "bg-active": color("Fundo do item selecionado ou da aba ativa"),
  border: color("Linhas finas entre regiões"),
  "border-strong": color("Bordas de campos e controles"),
  // Texto
  text: color("Texto principal"),
  "text-muted": color("Texto secundário: rótulos, metadados"),
  "text-faint": color("Texto terciário: dicas, placeholders"),
  // Destaque e estados
  accent: color("Cor de destaque (configuração do usuário ou do Space)"),
  "accent-hover": color("Destaque ao passar o mouse"),
  "accent-subtle": color("Fundo suave com a cor de destaque"),
  "text-on-accent": color("Texto sobre a cor de destaque"),
  "focus-ring": color("Contorno de foco do teclado"),
  selection: color("Seleção de texto"),
  danger: color("Erro e ações destrutivas"),
  warning: color("Aviso"),
  success: color("Sucesso"),
  "shadow-floating": color("Sombra dos elementos flutuantes"),
  scrim: color("Véu atrás de diálogos"),
  space: fixed("Cor do Space ativo; definida pelo app em tempo de execução"),
  // Tipografia
  "font-ui": fixed("Fonte da interface"),
  "font-text": fixed("Fonte do texto dos documentos"),
  "font-mono": fixed("Fonte de código"),
  "font-size-ui": fixed("Tamanho do texto da interface"),
  "font-size-small": fixed("Tamanho de textos pequenos da interface"),
  "font-size-text": fixed("Tamanho do texto dos documentos"),
  "line-height-text": color("Altura de linha do texto dos documentos"),
  // Grade de 4 e 8 px
  "space-1": fixed("4 px"),
  "space-2": fixed("8 px"),
  "space-3": fixed("12 px"),
  "space-4": fixed("16 px"),
  "space-6": fixed("24 px"),
  "space-8": fixed("32 px"),
  // Densidade
  "size-row": fixed("Altura de uma linha da árvore e de listas"),
  "size-tab": fixed("Altura das abas"),
  "size-bar": fixed("Altura da Task Bar e da Information Bar"),
  // Forma: flutuante é arredondado, fixo é reto
  "radius-floating": color("Raio de elementos flutuantes"),
  "radius-control": color("Raio de botões e campos"),
  "radius-fixed": fixed("Raio de painéis fixos (sempre 0)"),
  "duration-fast": fixed("Duração de transições curtas"),
} as const satisfies Record<string, TokenInfo>;

export type TokenName = keyof typeof TOKENS;
export type TokenValues = Record<TokenName, string>;

export const TOKEN_NAMES = Object.keys(TOKENS) as TokenName[];

export function isTokenName(name: string): name is TokenName {
  return Object.hasOwn(TOKENS, name);
}

export function cssVar(name: TokenName): string {
  return `--mo-${name}`;
}

export type ThemableToken = { [K in TokenName]: (typeof TOKENS)[K]["themable"] extends true ? K : never }[TokenName];

/** Cores dos temas embutidos claro e escuro. O destaque vem da configuração. */
export const BUILT_IN_COLORS: Record<ColorScheme, Readonly<Record<Exclude<ThemableToken, AccentDerived>, string>>> = {
  dark: {
    "bg-frame": "#1f1f23",
    "bg-panel": "#1f1f23",
    "bg-editor": "#18181b",
    "bg-elevated": "#2a2a30",
    "bg-hover": "#2c2c33",
    "bg-active": "#36363f",
    border: "#2e2e35",
    "border-strong": "#45454f",
    text: "#e6e6ea",
    "text-muted": "#a6a6b0",
    "text-faint": "#7c7c87",
    danger: "#f26d71",
    warning: "#e3a33b",
    success: "#4cbb72",
    "shadow-floating": "0 8px 24px rgb(0 0 0 / 0.45)",
    scrim: "rgb(0 0 0 / 0.5)",
    "line-height-text": "1.6",
    "radius-floating": "10px",
    "radius-control": "6px",
  },
  light: {
    "bg-frame": "#f3f3f5",
    "bg-panel": "#f3f3f5",
    "bg-editor": "#ffffff",
    "bg-elevated": "#ffffff",
    "bg-hover": "#e8e8ec",
    "bg-active": "#dcdce3",
    border: "#e1e1e6",
    "border-strong": "#c3c3cc",
    text: "#1d1d22",
    "text-muted": "#575761",
    "text-faint": "#83838d",
    danger: "#c62f38",
    warning: "#9a5d00",
    success: "#1d7f46",
    "shadow-floating": "0 8px 24px rgb(0 0 0 / 0.14)",
    scrim: "rgb(0 0 0 / 0.25)",
    "line-height-text": "1.6",
    "radius-floating": "10px",
    "radius-control": "6px",
  },
};

/** Derivados da cor de destaque; um tema pode sobrepor. */
type AccentDerived = "accent" | "accent-hover" | "accent-subtle" | "text-on-accent" | "focus-ring" | "selection";
