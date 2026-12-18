import { describe, expect, it } from "vitest";
import {
  appearanceFromSettings,
  computeTokens,
  contrastRatio,
  needsThemeChoice,
  readableOn,
  registerAppearanceSettings,
  resolveColorScheme,
  tokensToCss,
  type AppearanceInput,
} from "../src/appearance/appearance";
import { checkCss, checkThemePackage, type ThemePackage } from "../src/appearance/theme-package";
import { BUILT_IN_COLORS, TOKEN_NAMES, type ColorScheme } from "../src/appearance/tokens";
import { Settings } from "../src/settings/settings";

const base = (scheme: ColorScheme): AppearanceInput => ({
  scheme,
  accentColor: "#7c5cff",
  density: "normal",
  uiFontSize: 13,
  textFontSize: 16,
  fonts: { ui: "Inter", text: "Inter", mono: "JetBrains Mono" },
});

describe("Temas embutidos: contraste (WCAG AA)", () => {
  for (const scheme of ["light", "dark"] as const) {
    const c = BUILT_IN_COLORS[scheme];
    it(`${scheme}: texto e texto secundário ≥ 4,5 em todas as superfícies; texto terciário ≥ 3`, () => {
      for (const bg of [c["bg-frame"], c["bg-panel"], c["bg-editor"], c["bg-elevated"], c["bg-hover"]]) {
        expect(contrastRatio(c.text, bg), `text em ${bg}`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(c["text-muted"], bg), `text-muted em ${bg}`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(c["text-faint"], bg), `text-faint em ${bg}`).toBeGreaterThanOrEqual(3);
      }
    });
    it(`${scheme}: estados (erro, aviso, sucesso) ≥ 3 no documento`, () => {
      for (const t of ["danger", "warning", "success"] as const) {
        expect(contrastRatio(c[t], c["bg-editor"]), t).toBeGreaterThanOrEqual(3);
      }
    });
  }

  it("texto sobre o destaque escolhe a cor com mais contraste", () => {
    expect(readableOn("#7c5cff")).toBe("#ffffff");
    expect(readableOn("#ffd84d")).toBe("#111114");
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
  });
});

describe("computeTokens", () => {
  it("define todos os tokens, nos dois modos", () => {
    for (const scheme of ["light", "dark"] as const) {
      const tokens = computeTokens(base(scheme));
      for (const name of TOKEN_NAMES) expect(tokens[name], name).toMatch(/\S/);
    }
  });

  it("aplica densidade, tamanhos e fontes", () => {
    const t = computeTokens({ ...base("dark"), density: "compact", uiFontSize: 14, textFontSize: 18 });
    expect(t["size-row"]).toBe("22px");
    expect(t["font-size-ui"]).toBe("14px");
    expect(t["font-size-small"]).toBe("12px");
    expect(t["font-size-text"]).toBe("18px");
    expect(t["font-ui"]).toBe('"Inter Variable", "Inter", system-ui, sans-serif');
  });

  it("nome de fonte fora do padrão não entra no CSS", () => {
    const t = computeTokens({ ...base("dark"), fonts: { ui: 'x"; } body { display:none', text: "Inter", mono: "Fira Code" } });
    expect(t["font-ui"]).toBe("system-ui, sans-serif");
    expect(t["font-mono"]).toBe('"Fira Code Variable", "Fira Code", ui-monospace, monospace');
  });

  it("tema sobrepõe só os tokens que define, no modo certo", () => {
    const theme = { tokens: { dark: { "bg-editor": "#101010" } } } as unknown as ThemePackage;
    const dark = computeTokens({ ...base("dark"), theme });
    const light = computeTokens({ ...base("light"), theme });
    expect(dark["bg-editor"]).toBe("#101010");
    expect(dark.text).toBe(BUILT_IN_COLORS.dark.text);
    expect(light["bg-editor"]).toBe(BUILT_IN_COLORS.light["bg-editor"]);
  });

  it("gera um bloco CSS com uma variável por token", () => {
    const css = tokensToCss(computeTokens(base("light")));
    expect(css.startsWith(":root {\n")).toBe(true);
    expect(css).toContain("  --mo-bg-editor: #ffffff;");
    expect(css.match(/--mo-/g)?.length).toBe(TOKEN_NAMES.length);
  });
});

describe("Escolha de tema no primeiro uso", () => {
  it("segue o sistema até o usuário escolher; escolher 'sistema' também conta", () => {
    const s = new Settings();
    registerAppearanceSettings(s);
    expect(needsThemeChoice(s)).toBe(true);
    expect(appearanceFromSettings(s, true).scheme).toBe("dark");
    expect(appearanceFromSettings(s, false).scheme).toBe("light");
    s.set("appearance.theme", "system", "user");
    expect(needsThemeChoice(s)).toBe(false);
    s.set("appearance.theme", "dark", "user");
    expect(appearanceFromSettings(s, false).scheme).toBe("dark");
  });

  it("um Space pode ter tema próprio sem reabrir a escolha", () => {
    const s = new Settings();
    registerAppearanceSettings(s);
    s.set("appearance.theme", "light", "space");
    expect(needsThemeChoice(s)).toBe(true);
    expect(appearanceFromSettings(s, true).scheme).toBe("light");
  });

  it("tema de um modo só vale nesse modo", () => {
    const s = new Settings();
    registerAppearanceSettings(s);
    s.set("appearance.communityTheme", "ana.noite", "user");
    s.set("appearance.theme", "light", "user");
    const noite = { id: "ana.noite", modes: ["dark"], tokens: {} } as unknown as ThemePackage;
    const input = appearanceFromSettings(s, false, (id) => (id === "ana.noite" ? noite : undefined));
    expect(input.scheme).toBe("dark");
    expect(input.theme).toBe(noite);
    expect(resolveColorScheme("system", true)).toBe("dark");
  });
});

describe("Temas da comunidade: validação", () => {
  const valid = {
    id: "ana.noite",
    name: "Noite",
    version: "1.0.0",
    modes: ["dark"],
    tokens: { dark: { "bg-editor": "#101014", accent: "#ff7a59", "radius-floating": "14px" } },
    css: ".mo-tab { letter-spacing: 0.01em; background-image: url(data:image/png;base64,AAAA); }",
  };

  it("aceita um tema bem formado", () => {
    expect(checkThemePackage(valid)).toMatchObject({ ok: true });
  });

  it("recusa token desconhecido, token fixo, modo inválido e valor que escapa da declaração", () => {
    const result = checkThemePackage({
      ...valid,
      modes: ["dark", "sepia"],
      tokens: { dark: { "bg-qualquer": "#000", space: "#f00", text: "red; } body { display: none" } },
    });
    expect(result.ok).toBe(false);
    const problems = result.ok ? [] : result.problems.join("\n");
    expect(problems).toMatch(/modes/);
    expect(problems).toMatch(/token desconhecido: bg-qualquer/);
    expect(problems).toMatch(/space não pode ser mudado/);
    expect(problems).toMatch(/text: valor não pode/);
  });

  it("CSS não pode buscar nada na rede", () => {
    const cases = [
      '@import "https://x.com/a.css";',
      "input[value^=a] { background: url(https://x.com/a) }",
      "a { background: url( 'http://x.com' ) }",
      "a { background: url(//x.com/a) }",
      "a { background: url(fonte.woff) }",
      "a { background: image-set('https://x.com/a.png' 1x) }",
      "a { background: -webkit-image-set('x.png' 1x) }",
      "a { background: src('https://x.com') }",
      "a { background: u\\72l(https://x.com) }",
      "a { background: \\75 \\72 \\6c (https://x.com) }",
      "@\\69mport 'https://x.com';",
    ];
    for (const css of cases) expect(checkCss(css), css).not.toEqual([]);
  });

  it("CSS inofensivo passa, inclusive comentários que citam url()", () => {
    for (const css of [
      ".mo-tab { color: var(--mo-text-muted); }",
      "/* não use url(http://x) aqui */ .a { border-radius: 4px; }",
      ".a { background: url('data:image/svg+xml;utf8,<svg/>') }",
      ".a::before { content: '\\2022'; }",
    ]) {
      expect(checkCss(css), css).toEqual([]);
    }
  });
});
