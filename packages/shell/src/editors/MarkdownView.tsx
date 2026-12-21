import { Check, Copy } from "lucide-react";
import { useEffect, useState, type ReactElement } from "react";
import { documentMarkdown } from "../export/export";
import { useServices } from "../workbench/services";

/** Espera depois de uma edição para refazer o Markdown. */
const REFRESH_DELAY = 250;

/**
 * Visão Markdown de uma Página, só para leitura (ADR-037): o mesmo texto da
 * exportação, com as propriedades no frontmatter. Acompanha as edições.
 */
export function MarkdownView({ docId }: { docId: string }): ReactElement {
  const { session, host, ui, links } = useServices();
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stop: (() => void) | null = null;
    const refresh = () => {
      documentMarkdown(session, host, docId, links.blockRefs())
        .then((markdown) => {
          if (cancelled) return;
          setText(markdown ?? "");
          setFailed(false);
        })
        .catch(() => !cancelled && setFailed(true));
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, REFRESH_DELAY);
    };
    refresh();
    // Nomes, propriedades e links de outros documentos também mudam o texto.
    const stopTree = session.tree.events.on("tree.changed", schedule);
    void session.openDocument(docId).then((handle) => {
      if (cancelled) {
        void handle.release();
        return;
      }
      handle.doc.on("update", schedule);
      stop = () => {
        handle.doc.off("update", schedule);
        void handle.release();
      };
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      stopTree();
      stop?.();
    };
  }, [session, host, docId]);

  const copy = () => {
    if (text === null) return;
    navigator.clipboard.writeText(text).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => ui.toast("Não foi possível copiar", "error"),
    );
  };

  return (
    <div className="min-h-0 flex-1 overflow-auto" role="region" aria-label="Visão Markdown">
      <div className="mx-auto w-full max-w-[46rem] px-6 pb-12 pt-3">
        <div className="mb-2 flex items-center gap-2 text-small text-faint">
          <span className="flex-1">Markdown da exportação, só para leitura</span>
          <button
            type="button"
            onClick={copy}
            disabled={text === null}
            className="flex items-center gap-1 rounded-control px-1.5 py-0.5 hover:bg-hover hover:text-muted"
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? "Copiado" : "Copiar"}
          </button>
        </div>
        {failed ? (
          <p className="text-small text-danger">Não foi possível gerar o Markdown deste documento.</p>
        ) : (
          <pre
            aria-label="Markdown"
            className="whitespace-pre-wrap rounded-control border border-line bg-panel p-4 font-mono text-[13px] leading-relaxed text-fg [overflow-wrap:anywhere]"
          >
            {text ?? ""}
          </pre>
        )}
      </div>
    </div>
  );
}
