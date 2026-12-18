import {
  appearanceFromSettings,
  computeTokens,
  tokensToCss,
  type ColorScheme,
  type Settings,
  type ThemePackage,
  type ThemeSetting,
  type Unsubscribe,
} from "@morphea/core";

const WATCHED = [
  "appearance.theme",
  "appearance.communityTheme",
  "appearance.accentColor",
  "appearance.density",
  "appearance.uiFontSize",
  "editor.fontSize",
  "appearance.fontUi",
  "appearance.fontText",
  "appearance.fontMono",
];

export interface AppearanceControllerOptions {
  document?: Document;
  findTheme?: (id: string) => ThemePackage | undefined;
}

/**
 * Aplica a aparência na página: tokens em variáveis CSS, modo claro ou escuro,
 * cor do Space, CSS do tema e snippets. Reage às configurações e ao tema do sistema.
 *
 * Ordem das camadas de CSS (a última vence): tokens < CSS do tema < snippets.
 */
export class AppearanceController {
  private readonly doc: Document;
  private readonly findTheme: (id: string) => ThemePackage | undefined;
  private readonly tokenStyle: HTMLStyleElement;
  private readonly themeStyle: HTMLStyleElement;
  private readonly snippetStyle: HTMLStyleElement;
  private readonly media: MediaQueryList | null;
  private previewTheme: ThemeSetting | null = null;
  private spaceColor: string | null = null;
  private stops: Unsubscribe[] = [];
  private _scheme: ColorScheme = "light";

  constructor(
    private readonly settings: Settings,
    options: AppearanceControllerOptions = {},
  ) {
    this.doc = options.document ?? document;
    this.findTheme = options.findTheme ?? (() => undefined);
    this.tokenStyle = this.style("morphea-tokens");
    this.themeStyle = this.style("morphea-theme");
    this.snippetStyle = this.style("morphea-snippets");
    this.media = this.doc.defaultView?.matchMedia?.("(prefers-color-scheme: dark)") ?? null;
  }

  get scheme(): ColorScheme {
    return this._scheme;
  }

  start(): void {
    this.apply();
    this.stops.push(this.settings.watch(WATCHED, () => this.apply()));
    const onSystem = () => this.apply();
    this.media?.addEventListener("change", onSystem);
    this.stops.push(() => this.media?.removeEventListener("change", onSystem));
  }

  stop(): void {
    for (const stop of this.stops.splice(0)) stop();
  }

  /** Prévia ao vivo na tela de boas-vindas, sem gravar nada. `null` encerra a prévia. */
  preview(theme: ThemeSetting | null): void {
    this.previewTheme = theme;
    this.apply();
  }

  /** Cor do Space ativo (seletor, trilha, Information Bar). `null` usa a cor de destaque. */
  setSpaceColor(color: string | null): void {
    this.spaceColor = color && /^#[0-9a-fA-F]{3,6}$/.test(color) ? color : null;
    this.apply();
  }

  /** CSS dos snippets já validados (`loadCssSnippets`). */
  setSnippets(css: readonly string[]): void {
    this.snippetStyle.textContent = css.join("\n\n");
  }

  private apply(): void {
    const input = appearanceFromSettings(this.settings, this.media?.matches ?? false, this.findTheme);
    if (this.previewTheme) {
      input.scheme =
        this.previewTheme === "system" ? (this.media?.matches ? "dark" : "light") : this.previewTheme;
    }
    const tokens = computeTokens(input);
    if (this.spaceColor) tokens.space = this.spaceColor;
    this._scheme = input.scheme;
    // Miniaturas da tela de boas-vindas mostram os dois modos ao mesmo tempo.
    const thumbs = (["light", "dark"] as const)
      .map((scheme) => tokensToCss(computeTokens({ ...input, scheme }), `[data-theme-thumb="${scheme}"]`))
      .join("");
    this.tokenStyle.textContent = tokensToCss(tokens) + thumbs;
    this.themeStyle.textContent = input.theme?.css ?? "";
    const root = this.doc.documentElement;
    root.dataset.theme = input.scheme;
    root.style.colorScheme = input.scheme;
  }

  private style(id: string): HTMLStyleElement {
    let el = this.doc.getElementById(id) as HTMLStyleElement | null;
    if (!el) {
      el = this.doc.createElement("style");
      el.id = id;
      this.doc.head.appendChild(el);
    }
    return el;
  }
}
