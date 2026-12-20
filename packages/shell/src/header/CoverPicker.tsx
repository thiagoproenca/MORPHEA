import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { COVER_GALLERY } from "./covers";

/**
 * Escolha de capa (ADR-040): galeria de cores e gradientes, ou uma imagem
 * enviada do computador (vira anexo do documento).
 */
export function CoverPicker(props: {
  anchor: DOMRect;
  canUpload: boolean;
  onPick(cover: string): void;
  onUpload(file: File): void;
  onClose(): void;
}): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<"gallery" | "upload">("gallery");
  const [pos, setPos] = useState({ left: props.anchor.left, top: props.anchor.bottom + 4 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      left: Math.max(4, Math.min(props.anchor.right - r.width, window.innerWidth - r.width - 4)),
      top: Math.max(4, Math.min(props.anchor.bottom + 4, window.innerHeight - r.height - 4)),
    });
  }, [props.anchor]);

  useEffect(() => {
    const close = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) props.onClose();
    };
    window.addEventListener("mousedown", close, true);
    return () => window.removeEventListener("mousedown", close, true);
  }, [props]);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Escolher capa"
      className="fixed z-50 w-[22rem] rounded-floating border border-line bg-elevated shadow-floating"
      style={pos}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          props.onClose();
        }
      }}
    >
      <div className="flex gap-1 border-b border-line px-2 pt-1.5" role="tablist">
        {(
          [
            ["gallery", "Galeria"],
            ["upload", "Enviar imagem"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`-mb-px border-b-2 px-2 pb-1.5 text-small ${tab === id ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "gallery" ? (
        <div className="grid grid-cols-4 gap-2 p-3" role="listbox" aria-label="Cores e gradientes">
          {COVER_GALLERY.map((c) => (
            <button
              key={c.id}
              type="button"
              role="option"
              aria-selected={false}
              aria-label={c.label}
              title={c.label}
              onClick={() => {
                props.onPick(`color:${c.id}`);
                props.onClose();
              }}
              className="h-12 rounded-control border border-line hover:ring-2 hover:ring-accent"
              style={{ background: c.css }}
            />
          ))}
        </div>
      ) : (
        <div className="p-3">
          {props.canUpload ? (
            <>
              <label className="flex cursor-pointer items-center justify-center rounded-control border border-line bg-panel px-3 py-2 text-fg hover:bg-hover">
                Escolher uma imagem do computador
                <input
                  type="file"
                  accept="image/*"
                  aria-label="Imagem da capa"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.currentTarget.files?.[0];
                    if (file) {
                      props.onUpload(file);
                      props.onClose();
                    }
                  }}
                />
              </label>
              <p className="mt-2 text-small text-faint">Até 100 MB. Imagens largas ficam melhores; dá para reposicionar depois.</p>
            </>
          ) : (
            <p className="text-small text-muted">Este Space não aceita anexos.</p>
          )}
        </div>
      )}
    </div>
  );
}
