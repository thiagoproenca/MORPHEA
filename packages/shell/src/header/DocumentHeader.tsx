import { TreeError, type NodeId } from "@morphea/core";
import { FaceSlightlySmiling, Image as ImageIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from "react";
import { useServices, useTree } from "../workbench/services";
import { coverColor } from "./covers";
import { ItemIcon } from "./ItemIcon";

/**
 * Cabeçalho do documento (ADR-038): ícone e título no topo, como no Notion.
 * O título é o nome do documento: editá-lo renomeia (ao sair do campo ou com
 * Enter), e os links seguem a renomeação como no Explorador.
 */
export function DocumentHeader(props: {
  docId: NodeId;
  fallbackIcon: string;
  readOnly: boolean;
  /** Enter ou seta para baixo no fim do título: o cursor vai para o conteúdo. */
  onLeave(): void;
  /** Abre a escolha de ícone perto do botão clicado. */
  onOpenIconPicker(anchor: DOMRect): void;
  /** Abre a escolha de capa perto do botão clicado. */
  onOpenCoverPicker(anchor: DOMRect): void;
}): ReactElement | null {
  const { session, ui } = useServices();
  const tree = useTree();
  const node = tree.nodes.get(props.docId);
  const name = node?.name ?? "";
  const [draft, setDraft] = useState(name);
  const editing = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);

  // Renomeado em outro lugar (Explorador, outra aba): o título acompanha.
  useEffect(() => {
    if (!editing.current) setDraft(name);
  }, [name]);

  // A altura do campo segue o texto: títulos longos quebram linha.
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);

  const commit = (value: string = draft) => {
    // Só o que foi digitado agora: depois de Esc ou de já ter gravado, nada a fazer.
    if (!editing.current) return;
    editing.current = false;
    const next = value.replace(/\s+/g, " ").trim();
    if (next === "" || next === name) {
      setDraft(name);
      return;
    }
    try {
      session.tree.rename(props.docId, next);
    } catch (error) {
      setDraft(name);
      ui.toast(error instanceof TreeError ? error.message : "Não foi possível renomear", "error");
    }
  };

  // Fechar a aba com o título em edição não perde o nome digitado.
  const pending = useRef<() => void>(() => undefined);
  pending.current = () => {
    if (editing.current) commit();
  };
  useEffect(() => () => pending.current(), []);

  if (!node) return null;

  const missing = !props.readOnly && (!node.icon || !node.cover);
  const addRow = missing && (
    <div className="mb-1 flex h-6 items-center gap-1 opacity-0 transition-opacity group-hover/header:opacity-100 group-focus-within/header:opacity-100">
      {!node.icon && (
        <button
          type="button"
          onClick={(e) => props.onOpenIconPicker(e.currentTarget.getBoundingClientRect())}
          className="-ml-1.5 flex items-center gap-1.5 rounded-control px-1.5 py-0.5 text-small text-faint hover:bg-hover hover:text-muted"
        >
          <FaceSlightlySmiling size={14} />
          Adicionar ícone
        </button>
      )}
      {!node.cover && (
        <button
          type="button"
          onClick={(e) => props.onOpenCoverPicker(e.currentTarget.getBoundingClientRect())}
          className={`${node.icon ? "-ml-1.5" : ""} flex items-center gap-1.5 rounded-control px-1.5 py-0.5 text-small text-faint hover:bg-hover hover:text-muted`}
        >
          <ImageIcon size={14} />
          Adicionar capa
        </button>
      )}
    </div>
  );

  return (
    <>
      {node.cover && (
        <Cover
          docId={props.docId}
          cover={node.cover}
          y={node.coverY ?? 50}
          readOnly={props.readOnly}
          onChange={props.onOpenCoverPicker}
        />
      )}
    <header className={`mo-doc-header group/header flex shrink-0 justify-center px-6 ${node.cover ? "" : "pt-8"}`}>
      <div className="w-full" style={{ maxWidth: "var(--mo-doc-width)" }}>
        {node.cover && !node.icon && <div className="h-4" />}
        {!node.cover && addRow}
        {node.icon && (
          <button
            type="button"
            aria-label="Trocar ícone"
            disabled={props.readOnly}
            onClick={(e) => props.onOpenIconPicker(e.currentTarget.getBoundingClientRect())}
            className={`-ml-1 mb-1 flex h-14 w-14 items-center justify-center rounded-control enabled:hover:bg-hover ${
              node.cover ? "relative -mt-8" : ""
            }`}
          >
            <ItemIcon icon={node.icon} fallback={props.fallbackIcon} size={44} className="text-muted" />
          </button>
        )}
        {node.cover && addRow}
        <textarea
          ref={input}
          rows={1}
          value={draft}
          readOnly={props.readOnly}
          aria-label="Título"
          placeholder="Sem título"
          spellCheck
          onFocus={() => {
            editing.current = !props.readOnly;
          }}
          onChange={(e) => {
            editing.current = true;
            // Título é uma linha só: colar várias linhas junta tudo.
            setDraft(e.currentTarget.value.replace(/[\r\n]+/g, " "));
          }}
          onBlur={() => commit()}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              editing.current = false;
              setDraft(name);
              e.currentTarget.blur();
            } else if (e.key === "Enter" || (e.key === "ArrowDown" && e.currentTarget.selectionStart === draft.length)) {
              e.preventDefault();
              commit();
              props.onLeave();
            }
          }}
          style={{ fontFamily: "var(--mo-doc-font)" }}
          className="block w-full resize-none overflow-hidden bg-transparent text-[2rem] font-bold leading-tight text-fg outline-none placeholder:text-faint"
        />
      </div>
    </header>
    </>
  );
}

/**
 * Faixa da capa (ADR-040): imagem (anexo) ou cor da galeria. Ao passar o
 * mouse: trocar, reposicionar (só imagem, arrastando para cima e para baixo)
 * e remover.
 */
function Cover(props: { docId: NodeId; cover: string; y: number; readOnly: boolean; onChange(anchor: DOMRect): void }): ReactElement {
  const { session, assets } = useServices();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [moving, setMoving] = useState<number | null>(null);
  const image = props.cover.startsWith("asset:");

  useEffect(() => {
    if (!image) return;
    let alive = true;
    setFailed(false);
    assets.url(props.cover).then(
      (u) => alive && setUrl(u),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [assets, image, props.cover]);

  const y = moving ?? props.y;
  const drag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (moving === null) return;
    const start = event.clientY;
    const from = moving;
    const height = event.currentTarget.getBoundingClientRect().height;
    const move = (e: PointerEvent) => setMoving(Math.min(100, Math.max(0, from - ((e.clientY - start) / height) * 100)));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const button =
    "rounded-control bg-elevated/90 px-2 py-1 text-small text-fg shadow-floating backdrop-blur hover:bg-elevated";

  return (
    <div
      className={`group/cover relative h-[30vh] max-h-72 min-h-36 w-full shrink-0 overflow-hidden ${moving !== null ? "cursor-ns-resize" : ""}`}
      role="img"
      aria-label="Capa"
      style={image ? undefined : { background: coverColor(props.cover) }}
      onPointerDown={drag}
    >
      {image && url && !failed && (
        <img
          src={url}
          alt=""
          draggable={false}
          className="pointer-events-none h-full w-full select-none object-cover"
          style={{ objectPosition: `center ${y}%` }}
        />
      )}
      {image && failed && (
        <div className="flex h-full items-center justify-center bg-panel text-small text-faint">Imagem da capa não encontrada</div>
      )}
      {moving !== null && (
        <div className="pointer-events-none absolute inset-x-0 top-1/2 flex justify-center">
          <span className="rounded-control bg-elevated/90 px-2 py-1 text-small text-fg">Arraste a imagem para reposicionar</span>
        </div>
      )}
      {!props.readOnly && (
        <div
          className={`absolute bottom-2 right-3 flex gap-1 ${moving !== null ? "" : "opacity-0 group-hover/cover:opacity-100 group-focus-within/cover:opacity-100"}`}
        >
          {moving !== null ? (
            <>
              <button
                type="button"
                className={button}
                onClick={() => {
                  session.tree.setCover(props.docId, props.cover, moving);
                  setMoving(null);
                }}
              >
                Salvar posição
              </button>
              <button type="button" className={button} onClick={() => setMoving(null)}>
                Cancelar
              </button>
            </>
          ) : (
            <>
              <button type="button" className={button} onClick={(e) => props.onChange(e.currentTarget.getBoundingClientRect())}>
                Trocar capa
              </button>
              {image && url && (
                <button type="button" className={button} onClick={() => setMoving(props.y)}>
                  Reposicionar
                </button>
              )}
              <button type="button" className={button} onClick={() => session.tree.setCover(props.docId, null)}>
                Remover capa
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
