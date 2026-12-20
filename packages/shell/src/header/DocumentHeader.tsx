import { TreeError, type NodeId } from "@morphea/core";
import { Smile } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { useServices, useTree } from "../workbench/services";
import { IconPicker } from "./IconPicker";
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
}): ReactElement | null {
  const { session, ui } = useServices();
  const tree = useTree();
  const node = tree.nodes.get(props.docId);
  const name = node?.name ?? "";
  const [draft, setDraft] = useState(name);
  const editing = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const [picker, setPicker] = useState<DOMRect | null>(null);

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
  const setIcon = (icon: string | null) => {
    try {
      session.tree.setIcon(props.docId, icon);
    } catch {
      ui.toast("Não foi possível trocar o ícone", "error");
    }
  };

  return (
    <header className="mo-doc-header group/header flex shrink-0 justify-center px-6 pt-8">
      <div className="w-full max-w-[46rem]">
        {node.icon ? (
          <button
            type="button"
            aria-label="Trocar ícone"
            disabled={props.readOnly}
            onClick={(e) => setPicker(e.currentTarget.getBoundingClientRect())}
            className="-ml-1 mb-1 flex h-14 w-14 items-center justify-center rounded-control enabled:hover:bg-hover"
          >
            <ItemIcon icon={node.icon} fallback={props.fallbackIcon} size={44} className="text-muted" />
          </button>
        ) : (
          !props.readOnly && (
            <div className="mb-1 flex h-6 items-center gap-1 opacity-0 transition-opacity group-hover/header:opacity-100 group-focus-within/header:opacity-100">
              <button
                type="button"
                onClick={(e) => setPicker(e.currentTarget.getBoundingClientRect())}
                className="-ml-1.5 flex items-center gap-1.5 rounded-control px-1.5 py-0.5 text-small text-faint hover:bg-hover hover:text-muted focus-visible:opacity-100"
              >
                <Smile size={14} />
                Adicionar ícone
              </button>
            </div>
          )
        )}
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
          className="block w-full resize-none overflow-hidden bg-transparent text-[2rem] font-bold leading-tight text-fg outline-none placeholder:text-faint"
        />
      </div>
      {picker && (
        <IconPicker
          anchor={picker}
          hasIcon={node.icon !== undefined}
          onPick={(icon) => setIcon(icon)}
          onRemove={() => setIcon(null)}
          onClose={() => setPicker(null)}
        />
      )}
    </header>
  );
}
