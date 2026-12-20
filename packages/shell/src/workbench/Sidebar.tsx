import {
  isBarCollapsed,
  LAYOUT_SETTING_IDS,
  moveView,
  placeViews,
  readLayout,
  saveViewPlacement,
  setBarCollapsed,
  type BarPosition,
  type LayoutConfig,
  type Side,
  type SideMode,
} from "@morphea/core";
import type { ViewDefinition } from "@morphea/plugin-api";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from "react";
import { ChevronsDown, ChevronsUp } from "lucide-react";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { Icon, useServices, useUi, type WorkbenchServices } from "./services";
import { SIDEBAR_MAX, SIDEBAR_MIN, type UiState } from "./store";

/** Abaixo desta largura, as duas laterais abrem por cima dos editores. */
export const NARROW_WIDTH = 900;

export interface Disposition {
  readonly config: LayoutConfig;
  readonly views: Readonly<Record<Side, readonly ViewDefinition[]>>;
}

/**
 * Disposição da janela (ADR-036) com as vistas já distribuídas pelas
 * laterais. Muda quando as configurações ou as vistas registradas mudam.
 */
export function useDisposition(): Disposition {
  const { host, settings } = useServices();
  const cache = useRef<{ key: string; value: Disposition } | null>(null);
  const subscribe = useCallback(
    (cb: () => void) => {
      const a = host.views.events.on("changed", cb);
      const b = settings.watch(LAYOUT_SETTING_IDS, cb);
      return () => {
        a();
        b();
      };
    },
    [host, settings],
  );
  // Mesmo objeto enquanto nada muda, senão o React entra em laço.
  return useSyncExternalStore(subscribe, () => {
    const config = readLayout(settings);
    const all = host.views.all();
    const placed = placeViews(config, all);
    const key = JSON.stringify([config, placed]);
    if (cache.current?.key !== key) {
      const byId = new Map(all.map((v) => [v.id, v]));
      const pick = (ids: readonly string[]) => ids.map((id) => byId.get(id)).filter((v): v is ViewDefinition => !!v);
      cache.current = { key, value: { config, views: { left: pick(placed.left), right: pick(placed.right) } } };
    }
    return cache.current.value;
  });
}

/** Janela estreita: as laterais viram gavetas sobre os editores. */
export function useNarrow(): boolean {
  const subscribe = useCallback((cb: () => void) => {
    window.addEventListener("resize", cb);
    return () => window.removeEventListener("resize", cb);
  }, []);
  return useSyncExternalStore(subscribe, () => window.innerWidth < NARROW_WIDTH);
}

/** Modo que vale agora: na janela estreita, toda lateral flutua. */
export function effectiveMode(config: LayoutConfig, side: Side, narrow: boolean): SideMode {
  return narrow ? "floating" : config[side].mode;
}

const SIDE_STATE = {
  left: { visible: "sidebarVisible", width: "sidebarWidth", view: "leftView" },
  right: { visible: "rightVisible", width: "rightWidth", view: "rightView" },
} as const;

export function sideVisible(state: UiState, side: Side): boolean {
  return state[SIDE_STATE[side].visible];
}

/** Abre a lateral com a vista pedida; clicar de novo na vista aberta recolhe (quando a barra fica fora da lateral). */
export function showView(services: WorkbenchServices, side: Side, viewId: string, toggle: boolean): void {
  const keys = SIDE_STATE[side];
  services.ui.update((s) => {
    const open = s[keys.visible] && s[keys.view] === viewId;
    if (open && toggle) return { [keys.visible]: false } as Partial<UiState>;
    return { [keys.visible]: true, [keys.view]: viewId } as Partial<UiState>;
  });
}

/** Monta uma vista registrada (ela se monta num elemento, como os editores). */
function MountedView({ view }: { view: ViewDefinition }): ReactElement {
  const { workspace } = useServices();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const handle = view.mount(el, { workspace });
    // A vista limpa o que montou; apagar o elemento antes quebraria vistas em React.
    return () => handle.dispose();
  }, [view, workspace]);
  return <div ref={ref} className="h-full" />;
}

const SIDE_LABEL: Record<Side, string> = { left: "esquerda", right: "direita" };

/** Ícone da barra (h-7 w-7) e o espaço entre ícones (gap-0.5), em pixels. */
const ICON = 28;
const GAP = 2;
/** Padding horizontal da barra horizontal (px-2 dos dois lados). */
const PAD = 16;

/**
 * Quantos ícones cabem numa linha da barra horizontal, pela largura dela.
 * Mede a partir do momento em que a barra aparece (ela pode surgir depois,
 * quando as vistas são registradas), por isso recebe o elemento, não um ref.
 */
function useRowCapacity(el: HTMLElement | null, enabled: boolean): number {
  const [capacity, setCapacity] = useState(Number.POSITIVE_INFINITY);
  useEffect(() => {
    if (!enabled || !el) return;
    const measure = () => {
      const width = el.clientWidth;
      if (width > 0) setCapacity(Math.max(1, Math.floor((width - PAD + GAP) / (ICON + GAP))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el, enabled]);
  return capacity;
}

/**
 * Ícones que aparecem numa barra recolhida: os primeiros que cabem numa linha,
 * deixando lugar para o botão de expandir. A vista aberta nunca some: se ela
 * estiver entre as escondidas, toma o lugar da última visível.
 */
export function collapsedViews<T extends { id: string }>(views: readonly T[], capacity: number, activeId: string | undefined): T[] {
  const room = Math.max(1, capacity - 1);
  const shown = views.slice(0, room);
  const active = views.find((v) => v.id === activeId);
  if (active && !shown.includes(active)) shown[shown.length - 1] = active;
  return shown;
}

/**
 * Barra de vistas de uma lateral (a "Barra 1"). Vertical na borda ou entre a
 * lateral e os editores; horizontal no topo ou na base da lateral, onde quebra
 * linha para caber os ícones; ou dentro da faixa em toda a largura.
 * Botão direito num ícone move a vista para a outra lateral.
 */
export function ViewBar(props: {
  side: Side;
  orientation: "vertical" | "horizontal";
  /** Barra fora da lateral: clicar na vista aberta recolhe a lateral. */
  toggles: boolean;
  views: readonly ViewDefinition[];
  className?: string;
}): ReactElement | null {
  const services = useServices();
  const { host, settings, ui } = services;
  const active = useUi((s) => s[SIDE_STATE[props.side].view]);
  const visible = useUi((s) => sideVisible(s, props.side));
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [nav, setNav] = useState<HTMLElement | null>(null);
  const horizontal = props.orientation === "horizontal";
  const capacity = useRowCapacity(nav, horizontal);
  const collapsedSetting = useSyncExternalStore(
    useCallback((cb: () => void) => settings.watch(["layout.collapsedBars"], cb), [settings]),
    () => isBarCollapsed(settings, props.side),
  );
  // Engrenagem no fim da barra de vistas, como no Obsidian e no VS Code (ADR-039):
  // na da esquerda, ou na da direita se a esquerda não tiver vistas.
  const disposition = useDisposition();
  const gear = props.side === (disposition.views.left.length > 0 ? "left" : "right");
  if (props.views.length === 0) return null;
  const current = props.views.find((v) => v.id === active) ?? props.views[0];
  // Barra horizontal que não cabe numa linha: quebra linha, e um botão no fim
  // recolhe para uma linha só (e expande de novo).
  // A engrenagem ocupa um dos lugares da linha. Numa barra estreita demais
  // (menos de três lugares) ela sai: Ctrl+, e a barra de título continuam.
  const withGear = gear && (!horizontal || capacity >= 3);
  const room = withGear ? capacity - 1 : capacity;
  const overflows = horizontal && props.views.length > room;
  const collapsed = overflows && collapsedSetting;
  const shown = collapsed ? collapsedViews(props.views, room, current?.id) : props.views;
  const hidden = props.views.length - shown.length;
  const other: Side = props.side === "left" ? "right" : "left";

  const openMenu = (event: React.MouseEvent, view: ViewDefinition) => {
    event.preventDefault();
    setMenu({
      x: event.clientX,
      y: event.clientY,
      items: [
        {
          label: `Mover para a lateral ${SIDE_LABEL[other]}`,
          icon: other === "left" ? "panel-left" : "panel-right",
          run: () => {
            saveViewPlacement(settings, moveView(readLayout(settings), host.views.all(), view.id, other));
            showView(services, other, view.id, false);
          },
        },
        { separator: true },
        { label: "Disposição da janela…", icon: "layout-dashboard", run: () => ui.update({ settings: { section: "layout" } }) },
      ],
    });
  };

  return (
    <nav
      ref={setNav}
      aria-label={`Vistas da lateral ${SIDE_LABEL[props.side]}`}
      data-side={props.side}
      className={`flex shrink-0 gap-0.5 ${
        props.orientation === "vertical" ? "flex-col items-center px-1 py-2" : "flex-wrap items-center px-2 py-1"
      } ${props.className ?? ""}`}
    >
      {shown.map((v) => {
        const pressed = v.id === current?.id && visible;
        return (
          <button
            key={v.id}
            type="button"
            title={v.title}
            aria-label={v.title}
            aria-pressed={pressed}
            onClick={() => showView(services, props.side, v.id, props.toggles)}
            onContextMenu={(e) => openMenu(e, v)}
            className={`flex h-7 w-7 items-center justify-center rounded-control ${
              pressed ? "bg-active text-fg" : "text-muted hover:bg-hover hover:text-fg"
            }`}
          >
            <Icon name={v.icon} />
          </button>
        );
      })}
      {overflows && (
        <button
          type="button"
          title={collapsed ? `Mostrar todas as vistas (${hidden} ocultas)` : "Recolher a barra de vistas"}
          aria-label={collapsed ? `Mostrar todas as vistas (${hidden} ocultas)` : "Recolher a barra de vistas"}
          aria-expanded={!collapsed}
          onClick={() => setBarCollapsed(settings, props.side, !collapsed)}
          className="flex h-7 w-7 items-center justify-center rounded-control text-faint hover:bg-hover hover:text-fg"
        >
          {collapsed ? <ChevronsDown size={16} /> : <ChevronsUp size={16} />}
        </button>
      )}
      {withGear && (
        <button
          type="button"
          title="Configurações"
          aria-label="Configurações"
          onClick={() => void host.executeCommand("workbench.settings")}
          className={`flex h-7 w-7 items-center justify-center rounded-control text-muted hover:bg-hover hover:text-fg ${
            horizontal ? "ml-auto" : "mt-auto"
          }`}
        >
          <Icon name="settings" />
        </button>
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </nav>
  );
}

/** Faixa em toda a largura (layouts 2 e 4): vistas da esquerda no começo, da direita no fim. */
export function WindowBar({ position }: { position: "window-top" | "window-bottom" }): ReactElement {
  const { views } = useDisposition();
  return (
    <div
      className={`flex shrink-0 items-start justify-between gap-2 bg-frame ${position === "window-top" ? "border-b" : "border-t"} border-line`}
    >
      <ViewBar side="left" orientation="horizontal" toggles views={views.left} className="min-w-0 flex-1" />
      <ViewBar side="right" orientation="horizontal" toggles views={views.right} className="min-w-0 flex-1 justify-end" />
    </div>
  );
}

/** Barra vertical de uma lateral, na borda da janela ou entre a lateral e os editores. */
export function SideBarStrip({ side, position }: { side: Side; position: "outer" | "inner" }): ReactElement | null {
  const { views } = useDisposition();
  const border = (side === "left") === (position === "outer") ? "border-r" : "border-l";
  return <ViewBar side={side} orientation="vertical" toggles views={views[side]} className={`bg-frame ${border} border-line`} />;
}

/**
 * Uma lateral: a vista ativa, a barra de vistas quando ela fica no topo ou na
 * base, e a borda de ajuste de largura. Fixa, ocupa espaço ao lado dos
 * editores; flutuante, abre por cima deles com sombra e recolhe ao clicar fora.
 */
export function SidePanel({ side, floating }: { side: Side; floating: boolean }): ReactElement {
  const services = useServices();
  const { ui } = services;
  const { config, views } = useDisposition();
  const keys = SIDE_STATE[side];
  const active = useUi((s) => s[keys.view]);
  const width = useUi((s) => s[keys.width]);
  const list = views[side];
  const view = list.find((v) => v.id === active) ?? list[0];
  const bar: BarPosition = config.barPosition;
  const inside = bar === "top" || bar === "bottom";
  const label = side === "left" ? "Painel de Projetos" : "Painel direito";

  // Ajuste de largura pela borda que encosta nos editores.
  const direction = side === "left" ? 1 : -1;
  const setWidth = (w: number) => ui.update({ [keys.width]: Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, w)) } as Partial<UiState>);
  const startResize = (event: React.PointerEvent) => {
    const startX = event.clientX;
    const startWidth = width;
    const move = (e: PointerEvent) => setWidth(startWidth + direction * (e.clientX - startX));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.classList.remove("mo-resizing");
    };
    document.body.classList.add("mo-resizing");
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const position = floating
    ? `mo-side-floating absolute inset-y-0 z-30 ${side === "left" ? "left-0 border-r" : "right-0 border-l"}`
    : `relative ${side === "left" ? "border-r" : "border-l"}`;

  return (
    <aside
      className={`mo-sidebar flex shrink-0 flex-col border-line bg-panel ${position}`}
      style={{ width }}
      aria-label={label}
      data-side={side}
      data-floating={floating || undefined}
    >
      {inside && bar === "top" && list.length > 1 && (
        <ViewBar side={side} orientation="horizontal" toggles={false} views={list} className="border-b border-line" />
      )}
      <div className="min-h-0 flex-1">
        {view ? (
          <MountedView key={view.id} view={view} />
        ) : (
          <div className="p-4 text-muted">
            <p className="mb-1 font-medium text-fg">Lateral vazia</p>
            <p>Mova uma vista para cá pelo botão direito num ícone, ou em Disposição da janela.</p>
          </div>
        )}
      </div>
      {inside && bar === "bottom" && list.length > 1 && (
        <ViewBar side={side} orientation="horizontal" toggles={false} views={list} className="border-t border-line" />
      )}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Ajustar largura do painel"
        aria-valuemin={SIDEBAR_MIN}
        aria-valuemax={SIDEBAR_MAX}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={startResize}
        onKeyDown={(e) => {
          const step = e.key === "ArrowLeft" ? -16 : e.key === "ArrowRight" ? 16 : 0;
          if (step) setWidth(width + direction * step);
        }}
        className={`absolute top-0 z-10 h-full w-2 cursor-col-resize hover:bg-accent-subtle focus:bg-accent-subtle focus:outline-none ${
          side === "left" ? "-right-1" : "-left-1"
        }`}
      />
    </aside>
  );
}
