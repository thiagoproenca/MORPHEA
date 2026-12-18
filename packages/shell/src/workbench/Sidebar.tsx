import type { ViewDefinition, ViewLocation } from "@morphea/plugin-api";
import { useCallback, useEffect, useRef, useSyncExternalStore, type ReactElement } from "react";
import { SIDEBAR_MAX, SIDEBAR_MIN } from "./store";
import { Icon, useServices, useUi } from "./services";

function useViews(location: ViewLocation): ViewDefinition[] {
  const { host } = useServices();
  const cache = useRef<{ key: string; views: ViewDefinition[] } | null>(null);
  const subscribe = useCallback((cb: () => void) => host.views.events.on("changed", cb), [host]);
  // `getSnapshot` precisa devolver o mesmo array enquanto nada muda, senão o React entra em laço.
  return useSyncExternalStore(subscribe, () => {
    const views = host.views.all().filter((v) => v.defaultLocation === location);
    const key = views.map((v) => v.id).join("|");
    if (cache.current?.key !== key) cache.current = { key, views };
    return cache.current.views;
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

/**
 * Painel lateral esquerdo: as vistas viram ícones no topo (Vistas, wireframe 1.0)
 * e a vista ativa ocupa o resto. Largura ajustável arrastando a borda.
 */
export function LeftSidebar(): ReactElement | null {
  const { ui } = useServices();
  const views = useViews("left");
  const active = useUi((s) => s.leftView);
  const width = useUi((s) => s.sidebarWidth);
  const view = views.find((v) => v.id === active) ?? views[0];

  const startResize = (event: React.PointerEvent) => {
    const startX = event.clientX;
    const startWidth = width;
    const move = (e: PointerEvent) => {
      ui.update({ sidebarWidth: Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, startWidth + e.clientX - startX)) });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.classList.remove("mo-resizing");
    };
    document.body.classList.add("mo-resizing");
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <aside className="mo-sidebar relative flex shrink-0 flex-col border-r border-line bg-panel" style={{ width }} aria-label="Painel de Projetos">
      {views.length > 1 && (
        <nav className="flex h-bar shrink-0 items-center gap-0.5 border-b border-line px-2" aria-label="Vistas">
          {views.map((v) => (
            <button
              key={v.id}
              type="button"
              title={v.title}
              aria-label={v.title}
              aria-pressed={v.id === view?.id}
              onClick={() => ui.update({ leftView: v.id })}
              className={`flex h-7 w-7 items-center justify-center rounded-control ${
                v.id === view?.id ? "bg-active text-fg" : "text-muted hover:bg-hover hover:text-fg"
              }`}
            >
              <Icon name={v.icon} />
            </button>
          ))}
        </nav>
      )}
      <div className="min-h-0 flex-1">{view && <MountedView key={view.id} view={view} />}</div>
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
          if (step) ui.update({ sidebarWidth: Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, width + step)) });
        }}
        className="absolute top-0 -right-1 z-10 h-full w-2 cursor-col-resize hover:bg-accent-subtle focus:bg-accent-subtle focus:outline-none"
      />
    </aside>
  );
}

/** Painel direito recolhível: backlinks, sumário e origem de referência chegam com o M1 e o M3. */
export function RightSidebar(): ReactElement {
  const views = useViews("right");
  return (
    <aside className="flex w-64 shrink-0 flex-col border-l border-line bg-panel" aria-label="Painel direito">
      {views.length === 0 ? (
        <div className="p-4 text-muted">
          <p className="mb-1 font-medium text-fg">Painel direito</p>
          <p>Backlinks, sumário e a origem de uma referência vão aparecer aqui.</p>
        </div>
      ) : (
        views.map((v) => (
          <section key={v.id} className="flex min-h-0 flex-1 flex-col">
            <h2 className="flex h-bar items-center px-3 text-small font-semibold uppercase tracking-wide text-muted">{v.title}</h2>
            <div className="min-h-0 flex-1">
              <MountedView view={v} />
            </div>
          </section>
        ))
      )}
    </aside>
  );
}
