import { formatKeybinding, type CommandDefinition } from "@morphea/plugin-api";
import type { TreeNode } from "@morphea/core";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { rankBy, type FuzzyMatch } from "./fuzzy";
import { Icon, useServices, useTree, useUi } from "./services";
import { ItemIcon } from "../header/ItemIcon";

interface Entry {
  readonly key: string;
  readonly label: string;
  readonly detail?: string;
  readonly icon: string;
  /** Ícone escolhido para o documento (ADR-038), no lugar de `icon`. */
  readonly nodeIcon?: string;
  readonly hint?: string;
  run(): void;
}

const MAX_RESULTS = 60;

/**
 * Paleta de comandos e abrir rápido, como o Command Center do VS Code:
 * sem prefixo busca documentos do Space ativo; com ">" busca comandos.
 */
export function CommandPalette(): ReactElement | null {
  const palette = useUi((s) => s.palette);
  if (!palette) return null;
  return <PaletteBody initial={palette.mode === "commands" ? `>${palette.query}` : palette.query} />;
}

function PaletteBody({ initial }: { initial: string }): ReactElement {
  const services = useServices();
  const { host, ui, isMac, settings } = services;
  const tree = useTree();
  const [query, setQuery] = useState(initial);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef<Element | null>(document.activeElement);

  const commandsMode = query.startsWith(">");
  const text = commandsMode ? query.slice(1) : query;

  const entries = useMemo<Entry[]>(() => {
    if (commandsMode) {
      const table = services.keybindings();
      return host.commands
        .all()
        .filter((c) => host.isCommandEnabled(c))
        .map((c: CommandDefinition) => {
          const key = table.keybindingFor(c.id);
          return {
            key: c.id,
            label: c.category ? `${c.category}: ${c.title}` : c.title,
            icon: c.icon ?? "chevron-right",
            ...(key ? { hint: formatKeybinding(key, isMac) } : {}),
            run: () => void host.executeCommand(c.id),
          };
        });
    }
    const docs: { node: TreeNode; path: string }[] = [];
    for (const node of tree.nodes.values()) {
      if (node.kind !== "document" || tree.trashed.has(node.id)) continue;
      const path: string[] = [];
      let parent = tree.parentOf.get(node.id) ?? null;
      while (parent) {
        path.unshift(tree.nodes.get(parent)?.name ?? "");
        parent = tree.parentOf.get(parent) ?? null;
      }
      docs.push({ node, path: path.join(" › ") });
    }
    docs.sort((a, b) => b.node.updatedAt - a.node.updatedAt);
    return docs.map(({ node, path }) => ({
      key: node.id,
      label: node.name,
      ...(path ? { detail: path } : {}),
      icon: host.documentTypes.get(node.docType ?? "")?.icon ?? "file",
      ...(node.icon ? { nodeIcon: node.icon } : {}),
      run: () => services.openDocument(node.id),
    }));
  }, [commandsMode, host, tree, isMac, services, settings]);

  const ranked = useMemo(() => rankBy(entries, text, (e) => `${e.label} ${e.detail ?? ""}`).slice(0, MAX_RESULTS), [entries, text]);

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    inputRef.current?.focus();
    const input = inputRef.current;
    if (input) input.setSelectionRange(input.value.length, input.value.length);
  }, []);
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const close = () => {
    ui.update({ palette: null });
    if (restoreFocus.current instanceof HTMLElement) restoreFocus.current.focus();
  };
  const choose = (index: number) => {
    const entry = ranked[index]?.item;
    ui.update({ palette: null });
    entry?.run();
  };

  return (
    <div className="fixed inset-0 z-40" onMouseDown={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={commandsMode ? "Paleta de comandos" : "Abrir documento"}
        className="mx-auto mt-[8vh] flex max-h-[60vh] w-[min(620px,94vw)] flex-col overflow-hidden rounded-floating border border-line bg-elevated shadow-floating"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={commandsMode ? "Digite um comando" : "Buscar documento pelo nome (digite > para comandos)"}
          aria-controls="mo-palette-list"
          aria-activedescendant={ranked[active] ? `mo-palette-${active}` : undefined}
          className="h-11 shrink-0 border-b border-line bg-transparent px-4 text-fg outline-none placeholder:text-faint"
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
            else if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, ranked.length - 1));
            else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
            else if (e.key === "Enter") choose(active);
            else return;
            e.preventDefault();
          }}
        />
        <div ref={listRef} id="mo-palette-list" role="listbox" className="min-h-0 overflow-y-auto p-1">
          {ranked.length === 0 && (
            <p className="px-3 py-3 text-muted">{commandsMode ? "Nenhum comando encontrado" : "Nenhum documento encontrado"}</p>
          )}
          {ranked.map(({ item, match }, index) => (
            <div
              key={item.key}
              id={`mo-palette-${index}`}
              data-index={index}
              role="option"
              aria-selected={index === active}
              onMouseMove={() => setActive(index)}
              onClick={() => choose(index)}
              className={`flex h-8 cursor-default items-center gap-2.5 rounded-control px-3 ${index === active ? "bg-active" : ""}`}
            >
              <ItemIcon icon={item.nodeIcon} fallback={item.icon} className="text-muted" />
              <span className="truncate">
                <Highlighted text={item.label} match={match} />
              </span>
              {item.detail && <span className="min-w-0 truncate text-small text-faint">{item.detail}</span>}
              {item.hint && <kbd className="ml-auto shrink-0 font-ui text-small text-muted">{item.hint}</kbd>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Highlighted({ text, match }: { text: string; match: FuzzyMatch }): ReactElement {
  const marks = new Set(match.positions);
  return (
    <>
      {[...text].map((ch, i) =>
        marks.has(i) ? (
          <span key={i} className="font-semibold text-accent">
            {ch}
          </span>
        ) : (
          ch
        ),
      )}
    </>
  );
}
