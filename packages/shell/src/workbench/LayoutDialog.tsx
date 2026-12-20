import {
  BAR_POSITIONS,
  moveView,
  placeViews,
  readLayout,
  resetLayout,
  saveViewPlacement,
  setLayout,
  SIDE_MODES,
  type BarPosition,
  type Side,
} from "@morphea/core";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { useEffect, useRef, type ReactElement } from "react";
import { Icon, useServices, useUi } from "./services";
import { useDisposition } from "./Sidebar";

/** Figura de 64×40 de cada posição da barra de vistas: a barra em destaque. */
function BarPicture({ position }: { position: BarPosition }): ReactElement {
  const bar = { fill: "var(--mo-accent)" };
  const side = { fill: "var(--mo-bg-active)" };
  const shapes: ReactElement[] = [];
  const sideX = position === "outer" ? 6 : 0;
  const sideTop = position === "window-top" ? 6 : 0;
  const sideBottom = position === "window-bottom" ? 34 : 40;
  shapes.push(<rect key="s" x={sideX} y={sideTop} width={16} height={sideBottom - sideTop} style={side} />);
  if (position === "top") shapes.push(<rect key="b" x={0} y={0} width={16} height={5} style={bar} />);
  if (position === "bottom") shapes.push(<rect key="b" x={0} y={35} width={16} height={5} style={bar} />);
  if (position === "outer") shapes.push(<rect key="b" x={0} y={0} width={5} height={40} style={bar} />);
  if (position === "inner") shapes.push(<rect key="b" x={16} y={0} width={5} height={40} style={bar} />);
  if (position === "window-top") shapes.push(<rect key="b" x={0} y={0} width={64} height={5} style={bar} />);
  if (position === "window-bottom") shapes.push(<rect key="b" x={0} y={35} width={64} height={5} style={bar} />);
  return (
    <svg viewBox="0 0 64 40" width={64} height={40} aria-hidden="true" className="shrink-0 overflow-hidden rounded-[3px] border border-line">
      <rect x={0} y={0} width={64} height={40} style={{ fill: "var(--mo-bg-editor)" }} />
      {shapes}
    </svg>
  );
}

const SIDES: readonly { side: Side; label: string }[] = [
  { side: "left", label: "Esquerda" },
  { side: "right", label: "Direita" },
];

/**
 * Disposição da janela (ADR-036): onde fica a barra de vistas, se cada
 * lateral é fixa ou flutuante e em que lateral fica cada vista. Muda na hora.
 */
export function LayoutDialog(): ReactElement | null {
  const services = useServices();
  const { ui, settings, host } = services;
  const open = useUi((s) => s.layoutDialog);
  const { config, views } = useDisposition();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) ref.current?.focus();
  }, [open]);
  if (!open) return null;

  const close = () => ui.update({ layoutDialog: false });
  const all = host.views.all();
  const move = (viewId: string, to: Side, index?: number) =>
    saveViewPlacement(settings, moveView(readLayout(settings), all, viewId, to, index));
  const placed = placeViews(config, all);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-scrim pt-[10vh]" onMouseDown={close}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="mo-layout-title"
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            close();
          }
        }}
        className="flex max-h-[80vh] w-[min(640px,calc(100vw-2rem))] flex-col overflow-hidden rounded-floating border border-line bg-elevated shadow-floating outline-none"
      >
        <header className="flex items-start gap-3 border-b border-line px-5 py-4">
          <div className="flex-1">
            <h2 id="mo-layout-title" className="text-base font-semibold text-fg">
              Disposição da janela
            </h2>
            <p className="mt-0.5 text-small text-muted">Muda na hora e vale para todos os Spaces. Os temas não mexem nela.</p>
          </div>
          <button
            type="button"
            aria-label="Fechar"
            onClick={close}
            className="flex h-7 w-7 items-center justify-center rounded-control text-muted hover:bg-hover hover:text-fg"
          >
            <X size={16} />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <section>
            <h3 className="mb-2 text-small font-semibold uppercase tracking-wide text-muted">Barra de vistas</h3>
            <div role="radiogroup" aria-label="Barra de vistas" className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {BAR_POSITIONS.map((p) => {
                const checked = config.barPosition === p.value;
                return (
                  <button
                    key={p.value}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    onClick={() => setLayout(settings, "layout.barPosition", p.value)}
                    className={`flex items-center gap-2 rounded-control border p-2 text-left text-small ${
                      checked ? "border-accent bg-accent-subtle text-fg" : "border-line text-muted hover:bg-hover hover:text-fg"
                    }`}
                  >
                    <BarPicture position={p.value} />
                    <span>{p.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-small font-semibold uppercase tracking-wide text-muted">Laterais</h3>
            <div className="space-y-1.5">
              {SIDES.map(({ side, label }) => (
                <div key={side} className="flex items-center gap-3">
                  <span className="w-20 text-fg">{label}</span>
                  <div role="radiogroup" aria-label={`Lateral ${label.toLowerCase()}`} className="flex rounded-control border border-line p-0.5">
                    {SIDE_MODES.map((m) => {
                      const checked = config[side].mode === m.value;
                      return (
                        <button
                          key={m.value}
                          type="button"
                          role="radio"
                          aria-checked={checked}
                          onClick={() => setLayout(settings, side === "left" ? "layout.leftMode" : "layout.rightMode", m.value)}
                          className={`rounded-control px-3 py-0.5 text-small ${checked ? "bg-active text-fg" : "text-muted hover:text-fg"}`}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-small text-faint">
                    {config[side].mode === "floating" ? "Abre por cima dos editores e recolhe ao clicar fora" : "Fica ao lado dos editores"}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-small font-semibold uppercase tracking-wide text-muted">Vistas</h3>
            <ul aria-label="Vistas e suas laterais" className="space-y-0.5">
              {(["left", "right"] as const).flatMap((side) =>
                views[side].map((v, i) => (
                  <li key={v.id} className="flex items-center gap-2 rounded-control px-1 py-0.5 hover:bg-hover">
                    <Icon name={v.icon} size={16} className="shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 truncate text-fg">{v.title}</span>
                    <div role="radiogroup" aria-label={`Lateral de “${v.title}”`} className="flex rounded-control border border-line p-0.5">
                      {SIDES.map((s) => (
                        <button
                          key={s.side}
                          type="button"
                          role="radio"
                          aria-checked={side === s.side}
                          onClick={() => side !== s.side && move(v.id, s.side)}
                          className={`rounded-control px-2 py-0.5 text-small ${side === s.side ? "bg-active text-fg" : "text-muted hover:text-fg"}`}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      aria-label={`Subir “${v.title}”`}
                      disabled={i === 0}
                      onClick={() => move(v.id, side, i - 1)}
                      className="flex h-6 w-6 items-center justify-center rounded-control text-muted hover:bg-active hover:text-fg disabled:opacity-30"
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Descer “${v.title}”`}
                      disabled={i === placed[side].length - 1}
                      onClick={() => move(v.id, side, i + 1)}
                      className="flex h-6 w-6 items-center justify-center rounded-control text-muted hover:bg-active hover:text-fg disabled:opacity-30"
                    >
                      <ArrowDown size={14} />
                    </button>
                  </li>
                )),
              )}
            </ul>
            <p className="mt-1.5 text-small text-faint">Também dá para mover pelo botão direito no ícone da vista.</p>
          </section>
        </div>

        <footer className="flex items-center justify-between gap-2 border-t border-line px-5 py-3">
          <button
            type="button"
            onClick={() => resetLayout(settings)}
            className="rounded-control px-2 py-1 text-small text-muted hover:bg-hover hover:text-fg"
          >
            Restaurar disposição padrão
          </button>
          <button
            type="button"
            onClick={close}
            className="rounded-control bg-accent px-3 py-1 font-medium text-on-accent hover:opacity-90"
          >
            Pronto
          </button>
        </footer>
      </div>
    </div>
  );
}
