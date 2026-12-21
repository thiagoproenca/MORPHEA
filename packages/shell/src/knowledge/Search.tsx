import { Search as SearchIcon, X } from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useSyncExternalStore, type ReactElement } from "react";
import { Icon, useServices, useUi } from "../workbench/services";
import type { SearchHit } from "./search-index";
import { ItemIcon } from "../header/ItemIcon";

/** Texto com os trechos marcados em destaque. */
function Marked({ text, marks }: { text: string; marks: readonly (readonly [number, number])[] }): ReactElement {
  const parts: ReactElement[] = [];
  let at = 0;
  marks.forEach(([a, b], i) => {
    if (a > at) parts.push(<span key={`t${i}`}>{text.slice(at, a)}</span>);
    parts.push(
      <mark key={`m${i}`} className="rounded-[2px] bg-accent-subtle text-fg">
        {text.slice(a, b)}
      </mark>,
    );
    at = b;
  });
  if (at < text.length) parts.push(<span key="end">{text.slice(at)}</span>);
  return <>{parts}</>;
}

function useSearchRevision(): number {
  const { search, links } = useServices();
  const subscribe = useCallback(
    (cb: () => void) => {
      const a = search.onChange(cb);
      const b = links.onChange(cb);
      return () => {
        a();
        b();
      };
    },
    [search, links],
  );
  return useSyncExternalStore(subscribe, () => search.revision * 2 + (links.ready ? 1 : 0));
}

/**
 * Vista Busca (ADR-029): palavras do nome, dos títulos, do texto e das
 * propriedades, sem diferença de acento e maiúscula, por começo de palavra.
 * Enter abre o primeiro resultado.
 */
export function Search(): ReactElement {
  const services = useServices();
  const { search, links, host } = services;
  const query = useUi((s) => s.searchQuery);
  const setQuery = (searchQuery: string) => services.ui.update({ searchQuery });
  const deferred = useDeferredValue(query);
  const input = useRef<HTMLInputElement>(null);
  const focusRequest = useUi((s) => s.searchFocus);
  const revision = useSearchRevision();

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focusRequest]);

  const hits: SearchHit[] = useMemo(
    () => (deferred.trim() === "" ? [] : search.search(deferred)),
    // A revisão refaz a busca quando o índice muda.
    [deferred, search, revision],
  );

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-bar shrink-0 items-center px-3">
        <h2 className="text-small font-semibold uppercase tracking-wide text-muted">Busca</h2>
      </div>
      <div className="px-2 pb-2">
        <div className="flex items-center gap-1.5 rounded-control border border-line bg-editor px-2 focus-within:border-accent">
          <SearchIcon size={14} className="shrink-0 text-faint" />
          <input
            ref={input}
            type="search"
            value={query}
            aria-label="Buscar no Space"
            placeholder="Buscar no Space"
            className="min-w-0 flex-1 bg-transparent py-1 text-fg outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
            onChange={(e) => setQuery(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && hits[0]) services.openDocument(hits[0].id, { preview: true });
              if (e.key === "Escape") setQuery("");
            }}
          />
          {query && (
            <button
              type="button"
              aria-label="Limpar a busca"
              onClick={() => {
                setQuery("");
                input.current?.focus();
              }}
              className="text-faint hover:text-fg"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-2">
        {query.trim() === "" ? (
          <p className="px-2 text-small text-faint">
            Palavras do título, do texto ou das propriedades. Acentos e maiúsculas não importam, e o começo de uma palavra
            basta. Para tags, #nome ou tag:nome.
          </p>
        ) : !links.ready ? (
          <p className="px-2 text-small text-faint">Lendo os documentos do Space…</p>
        ) : hits.length === 0 ? (
          <p className="px-2 text-small text-faint">Nada encontrado para “{query.trim()}”.</p>
        ) : (
          <>
            <p className="px-2 pb-1 text-small text-faint" role="status">
              {hits.length} {hits.length === 1 ? "documento" : "documentos"}
            </p>
            <ul aria-label="Resultados da busca">
              {hits.map((hit) => (
                <li key={hit.id}>
                  <button
                    type="button"
                    onClick={() => services.openDocument(hit.id, { preview: true })}
                    onDoubleClick={() => services.openDocument(hit.id)}
                    className="flex w-full items-start gap-2 rounded-control px-2 py-1.5 text-left hover:bg-hover"
                  >
                    <ItemIcon
                      icon={hit.icon}
                      fallback={host.documentTypes.get(hit.docType)?.icon ?? "file"}
                      className="mt-0.5 text-muted"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-fg">
                        <Marked text={hit.name} marks={hit.nameMarks} />
                      </span>
                      {hit.path && <span className="block truncate text-small text-faint">{hit.path}</span>}
                      {hit.snippets.map((s, i) => (
                        <span key={i} className="mt-0.5 block text-small leading-snug text-muted [overflow-wrap:anywhere]">
                          <Marked text={s.text} marks={s.marks} />
                        </span>
                      ))}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
