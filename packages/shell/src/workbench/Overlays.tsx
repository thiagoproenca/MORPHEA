import { CircleAlert, Info, X } from "lucide-react";
import { useEffect, useRef, type ReactElement } from "react";
import { useServices, useUi } from "./services";

/** Avisos curtos no canto inferior direito. */
export function Toasts(): ReactElement {
  const { ui } = useServices();
  const toasts = useUi((s) => s.toasts);
  return (
    <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-12 z-50 flex w-80 flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.kind === "error" ? "alert" : "status"}
          className="pointer-events-auto flex items-start gap-2 rounded-floating border border-line bg-elevated p-3 shadow-floating"
        >
          {t.kind === "error" ? (
            <CircleAlert size={16} className="mt-0.5 shrink-0 text-danger" />
          ) : (
            <Info size={16} className="mt-0.5 shrink-0 text-accent" />
          )}
          <span className="flex-1">{t.message}</span>
          {t.action && (
            <button
              type="button"
              className="-my-0.5 shrink-0 rounded-control px-1.5 py-0.5 font-medium text-accent hover:bg-hover"
              onClick={() => {
                ui.dismiss(t.id);
                t.action?.run();
              }}
            >
              {t.action.label}
            </button>
          )}
          <button
            type="button"
            aria-label="Fechar aviso"
            className="text-faint hover:text-fg"
            onClick={() => ui.dismiss(t.id)}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

/** Pedido de confirmação para ações que não têm volta. */
export function ConfirmDialog(): ReactElement | null {
  const request = useUi((s) => s.confirm);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Foco no "Cancelar": Enter por engano não apaga nada.
    if (request) cancelRef.current?.focus();
  }, [request]);
  if (!request) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-scrim pt-[18vh]" onMouseDown={() => request.resolve(false)}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="mo-confirm-title"
        aria-describedby="mo-confirm-message"
        className="w-[min(440px,92vw)] rounded-floating border border-line bg-elevated p-5 shadow-floating"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") request.resolve(false);
        }}
      >
        <h2 id="mo-confirm-title" className="mb-2 text-doc font-semibold">
          {request.title}
        </h2>
        <p id="mo-confirm-message" className="mb-5 text-muted">
          {request.message}
        </p>
        <div className="flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            className="h-8 rounded-control border border-line-strong px-3 hover:bg-hover"
            onClick={() => request.resolve(false)}
          >
            {request.cancelLabel ?? "Cancelar"}
          </button>
          <button
            type="button"
            className={`h-8 rounded-control px-3 font-medium ${
              request.danger ? "bg-danger text-on-accent" : "bg-accent text-on-accent hover:bg-accent-hover"
            }`}
            onClick={() => request.resolve(true)}
          >
            {request.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
