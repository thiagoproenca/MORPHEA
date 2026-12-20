import type { Settings } from "../settings/settings";
import type { SettingDefinition } from "../settings/schema";

/**
 * Disposição da janela (ADR-036): dado nas configurações do app (não do
 * Space), separado do tema.
 * Diz onde fica a barra de vistas, se cada lateral é fixa ou flutuante e
 * quais vistas ficam em cada lateral. Temas só mudam a aparência.
 */

export type Side = "left" | "right";

/**
 * Onde fica a barra de vistas (a "Barra 1"):
 * - `outer`: faixa vertical na borda da janela, por fora da lateral (VS Code);
 * - `inner`: faixa vertical entre a lateral e os editores;
 * - `top` / `bottom`: linha no topo ou na base da própria lateral (cresce em
 *   altura para caber os ícones);
 * - `window-top` / `window-bottom`: faixa em toda a largura da janela, com as
 *   vistas da esquerda no começo e as da direita no fim;
 * - `hidden`: sem barra; as vistas abrem pela paleta.
 */
export type BarPosition = "outer" | "inner" | "top" | "bottom" | "window-top" | "window-bottom" | "hidden";

/** Fixa ocupa espaço ao lado dos editores; flutuante abre por cima deles e recolhe. */
export type SideMode = "docked" | "floating";

export const BAR_POSITIONS: readonly { readonly value: BarPosition; readonly label: string }[] = [
  { value: "top", label: "No topo da lateral" },
  { value: "bottom", label: "Na base da lateral" },
  { value: "outer", label: "Na borda da janela" },
  { value: "inner", label: "Entre a lateral e os editores" },
  { value: "window-top", label: "Faixa em cima, em toda a largura" },
  { value: "window-bottom", label: "Faixa embaixo, em toda a largura" },
  { value: "hidden", label: "Oculta (vistas pela paleta)" },
];

export const SIDE_MODES: readonly { readonly value: SideMode; readonly label: string }[] = [
  { value: "docked", label: "Fixa" },
  { value: "floating", label: "Flutuante" },
];

/** A disposição é do app, não do Space: só a camada do usuário. */
const APP_ONLY = ["user"] as const;

export const LAYOUT_SETTINGS: readonly SettingDefinition[] = [
  {
    id: "layout.barPosition",
    title: "Barra de vistas",
    description: "Onde ficam os ícones das vistas.",
    schema: { type: "enum", default: "top", options: BAR_POSITIONS.map((p) => p.value) },
    scopes: APP_ONLY,
  },
  {
    id: "layout.leftMode",
    title: "Lateral esquerda",
    schema: { type: "enum", default: "docked", options: SIDE_MODES.map((m) => m.value) },
    scopes: APP_ONLY,
  },
  {
    id: "layout.rightMode",
    title: "Lateral direita",
    schema: { type: "enum", default: "docked", options: SIDE_MODES.map((m) => m.value) },
    scopes: APP_ONLY,
  },
  {
    id: "layout.leftViews",
    title: "Vistas da lateral esquerda",
    description: "IDs das vistas, em ordem. Vistas não listadas vão para o lado que elas pedem.",
    schema: { type: "string-list", default: [], maxItems: 100 },
    scopes: APP_ONLY,
  },
  {
    id: "layout.collapsedBars",
    title: "Barras de vistas recolhidas",
    description: "Barras horizontais que mostram uma linha só (left, right).",
    schema: { type: "string-list", default: [], maxItems: 10 },
    scopes: APP_ONLY,
  },
  {
    id: "layout.rightViews",
    title: "Vistas da lateral direita",
    description: "IDs das vistas, em ordem. Vistas não listadas vão para o lado que elas pedem.",
    schema: { type: "string-list", default: [], maxItems: 100 },
    scopes: APP_ONLY,
  },
];

export const LAYOUT_SETTING_IDS = LAYOUT_SETTINGS.map((s) => s.id);

export interface LayoutConfig {
  readonly barPosition: BarPosition;
  readonly left: { readonly mode: SideMode; readonly views: readonly string[] };
  readonly right: { readonly mode: SideMode; readonly views: readonly string[] };
}

export function readLayout(settings: Settings): LayoutConfig {
  return {
    barPosition: settings.get<BarPosition>("layout.barPosition"),
    left: { mode: settings.get<SideMode>("layout.leftMode"), views: settings.get<string[]>("layout.leftViews") },
    right: { mode: settings.get<SideMode>("layout.rightMode"), views: settings.get<string[]>("layout.rightViews") },
  };
}

/** Uma vista registrada, como a disposição precisa vê-la. */
export interface PlaceableView {
  readonly id: string;
  /** Lado que a vista pede quando a disposição não diz nada. */
  readonly defaultLocation?: string;
}

/**
 * Em que lateral fica cada vista, em ordem. Primeiro o que a disposição lista
 * (uma vista listada nos dois lados fica no primeiro, a esquerda); depois as
 * vistas não listadas, no lado que pedem, na ordem em que foram registradas.
 * IDs de vistas que não existem (plugin desativado) são ignorados e mantidos
 * na configuração, para a vista voltar ao lugar quando o plugin voltar.
 */
export function placeViews(config: LayoutConfig, views: readonly PlaceableView[]): Record<Side, string[]> {
  const known = new Set(views.map((v) => v.id));
  const placed = new Set<string>();
  const out: Record<Side, string[]> = { left: [], right: [] };
  for (const side of ["left", "right"] as const) {
    for (const id of config[side].views) {
      if (!known.has(id) || placed.has(id)) continue;
      out[side].push(id);
      placed.add(id);
    }
  }
  for (const view of views) {
    if (placed.has(view.id)) continue;
    out[view.defaultLocation === "right" ? "right" : "left"].push(view.id);
    placed.add(view.id);
  }
  return out;
}

/**
 * Move uma vista para uma lateral, na posição `index` (fim, se omitido), e
 * devolve as listas completas dos dois lados para gravar. Listar tudo fixa
 * a ordem atual, inclusive das vistas que estavam no lado padrão.
 */
export function moveView(
  config: LayoutConfig,
  views: readonly PlaceableView[],
  viewId: string,
  to: Side,
  index?: number,
): Record<Side, string[]> {
  const placed = placeViews(config, views);
  const next: Record<Side, string[]> = {
    left: placed.left.filter((id) => id !== viewId),
    right: placed.right.filter((id) => id !== viewId),
  };
  const target = next[to];
  const at = index === undefined ? target.length : Math.max(0, Math.min(index, target.length));
  target.splice(at, 0, viewId);
  // Mantém IDs de vistas ausentes (plugin desativado) onde estavam.
  const missing = (side: Side) => config[side].views.filter((id) => !views.some((v) => v.id === id));
  return { left: [...next.left, ...missing("left")], right: [...next.right, ...missing("right")] };
}

/** Grava uma configuração da disposição. Ela é do app: sempre na camada do usuário. */
export function setLayout(settings: Settings, id: string, value: unknown): void {
  settings.set(id, value, "user");
}

/** Grava em que lateral fica cada vista. */
export function saveViewPlacement(settings: Settings, placement: Record<Side, string[]>): void {
  setLayout(settings, "layout.leftViews", placement.left);
  setLayout(settings, "layout.rightViews", placement.right);
}

/** Volta toda a disposição ao padrão (desfaz também o que plugins tenham mudado). */
export function resetLayout(settings: Settings): void {
  for (const id of LAYOUT_SETTING_IDS) settings.reset(id, "user");
}

/** Barras recolhidas (só a primeira linha de ícones aparece). */
export function isBarCollapsed(settings: Settings, bar: Side): boolean {
  return settings.get<string[]>("layout.collapsedBars").includes(bar);
}

export function setBarCollapsed(settings: Settings, bar: Side, collapsed: boolean): void {
  const current = settings.get<string[]>("layout.collapsedBars").filter((b) => b !== bar);
  setLayout(settings, "layout.collapsedBars", collapsed ? [...current, bar] : current);
}
