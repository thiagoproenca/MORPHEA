import { formatKeybinding, type CommandDefinition } from "@morphea/plugin-api";
import { TreeError, type TreeNode } from "@morphea/core";
import { documentAliases } from "../knowledge/links";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { revealHeading } from "../editors/reveal";
import { defaultDocumentType } from "./doc-types";
import { normalizeForSearch, rankBy, type FuzzyMatch } from "./fuzzy";
import { useServices, useTree, useUi } from "./services";
import { MAX_RECENT_COMMANDS, pushRecent } from "./store";
import { ItemIcon } from "../header/ItemIcon";

interface Entry {
  readonly key: string;
  readonly label: string;
  readonly detail?: string;
  readonly icon: string;
  /** Ícone escolhido para o documento (ADR-038), no lugar de `icon`. */
  readonly nodeIcon?: string;
  readonly hint?: string;
  /** Grupo mostrado quando a busca está vazia, como "Usados recentemente" no VS Code. */
  readonly group?: string;
  /** Comando rodado: entra nos usados recentemente. */
  readonly commandId?: string;
  run(): void;
}

type Mode = "documents" | "commands" | "headings";

const MAX_RESULTS = 60;
const NO_MATCH: FuzzyMatch = { score: 0, positions: [] };

/**
 * Paleta de comandos e abrir rápido, como o Command Center do VS Code e o
 * seletor rápido do Obsidian: sem prefixo busca documentos do Space ativo,
 * ">" busca comandos e "#" busca títulos em todos os documentos.
 */
export function CommandPalette(): ReactElement | null {
  const palette = useUi((s) => s.palette);
  if (!palette) return null;
  return <PaletteBody initial={palette.mode === "commands" ? `>${palette.query}` : palette.query} />;
}

function modeOf(query: string): Mode {
  if (query.startsWith(">")) return "commands";
  if (query.startsWith("#")) return "headings";
  return "documents";
}

function PaletteBody({ initial }: { initial: string }): ReactElement {
  const services = useServices();
  const { host, ui, isMac, settings } = services;
  const tree = useTree();
  const recentDocs = useUi((s) => s.recentDocs);
  const recentCommands = useUi((s) => s.recentCommands);
  const activeDoc = useUi((s) => s.activeDoc);
  const [query, setQuery] = useState(initial);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef<Element | null>(document.activeElement);

  const mode = modeOf(query);
  const text = mode === "documents" ? query : query.slice(1);
  const empty = text.trim() === "";

  /** Documentos vivos: os abertos por último primeiro, depois os editados por último. */
  const docs = useMemo(() => {
    const all: { node: TreeNode; path: string; recent: boolean }[] = [];
    const rank = new Map(recentDocs.map((id, i) => [id, i]));
    for (const node of tree.nodes.values()) {
      if (node.kind !== "document" || tree.trashed.has(node.id)) continue;
      const path: string[] = [];
      let parent = tree.parentOf.get(node.id) ?? null;
      while (parent) {
        path.unshift(tree.nodes.get(parent)?.name ?? "");
        parent = tree.parentOf.get(parent) ?? null;
      }
      all.push({ node, path: path.join(" › "), recent: rank.has(node.id) });
    }
    all.sort((a, b) => {
      const ra = rank.get(a.node.id) ?? Infinity;
      const rb = rank.get(b.node.id) ?? Infinity;
      return ra !== rb ? ra - rb : b.node.updatedAt - a.node.updatedAt;
    });
    return all;
  }, [tree, recentDocs]);

  const entries = useMemo<Entry[]>(() => {
    if (mode === "commands") {
      const table = services.keybindings();
      const recent = new Map(recentCommands.map((id, i) => [id, i]));
      const label = (c: CommandDefinition) => (c.category ? `${c.category}: ${c.title}` : c.title);
      return host.commands
        .all()
        .filter((c) => host.isCommandEnabled(c))
        .sort((a, b) => {
          const ra = recent.get(a.id) ?? Infinity;
          const rb = recent.get(b.id) ?? Infinity;
          return ra !== rb ? ra - rb : label(a).localeCompare(label(b), "pt-BR");
        })
        .map((c: CommandDefinition) => {
          const key = table.keybindingFor(c.id);
          return {
            key: c.id,
            label: label(c),
            icon: c.icon ?? "chevron-right",
            group: recent.has(c.id) ? "Usados recentemente" : "Outros comandos",
            commandId: c.id,
            ...(key ? { hint: formatKeybinding(key, isMac) } : {}),
            run: () => void host.executeCommand(c.id),
          };
        });
    }
    if (mode === "headings") {
      const out: Entry[] = [];
      for (const { node } of docs) {
        services.links.headingsOf(node.id).forEach((heading, i) =>
          out.push({
            key: `${node.id}#${i}`,
            label: heading,
            detail: node.name,
            icon: "hash",
            run: () => {
              services.openDocument(node.id);
              void revealHeading(services, node.id, heading);
            },
          }),
        );
      }
      return out;
    }
    // O documento aberto não aparece de cara: Enter leva ao anterior, como no Obsidian.
    const out: Entry[] = docs
      .filter(({ node }) => !(empty && node.id === activeDoc))
      .map(({ node, path, recent }) => ({
        key: node.id,
        label: node.name,
        ...(path ? { detail: path } : {}),
        icon: host.documentTypes.get(node.docType ?? "")?.icon ?? "file",
        ...(node.icon ? { nodeIcon: node.icon } : {}),
        group: recent ? "Abertos recentemente" : "Outros documentos",
        run: () => services.openDocument(node.id),
      }));
    // Apelidos (ADR-047): buscando, cada um acha o documento, como no Obsidian.
    if (!empty) {
      for (const { node } of docs) {
        for (const alias of documentAliases(tree, node.id)) {
          out.push({
            key: `${node.id}\u0000${alias}`,
            label: alias,
            detail: `Apelido de “${node.name}”`,
            icon: "corner-down-right",
            run: () => services.openDocument(node.id),
          });
        }
      }
    }
    return out;
  }, [mode, host, docs, isMac, services, settings, recentCommands, activeDoc, empty]);

  /** "Criar página …" no fim, quando nenhum documento tem esse nome (como no Obsidian e no Notion). */
  const create = useMemo<Entry | null>(() => {
    const name = text.trim();
    if (mode !== "documents" || name === "") return null;
    const type = defaultDocumentType(host);
    if (!type) return null;
    const wanted = normalizeForSearch(name);
    if (
      docs.some(
        ({ node }) =>
          normalizeForSearch(node.name) === wanted ||
          documentAliases(tree, node.id).some((a) => normalizeForSearch(a) === wanted),
      )
    ) {
      return null;
    }
    return {
      key: "\0create",
      label: `Criar página “${name}”`,
      icon: "file-plus",
      hint: isMac ? "⇧↵" : "Shift+Enter",
      run: () => {
        try {
          const node = services.session.tree.createDocument({ name, docType: type.id });
          services.openDocument(node.id);
        } catch (error) {
          ui.toast(error instanceof TreeError ? error.message : "Não foi possível criar a página", "error");
        }
      },
    };
  }, [mode, text, docs, host, isMac, services, ui]);

  const ranked = useMemo(() => {
    const ranked = rankBy(entries, text, (e) => `${e.label} ${e.detail ?? ""}`);
    // Nome (ou apelido) igual ao digitado vem antes do que só bate aproximado.
    const wanted = normalizeForSearch(text.trim());
    const exact = wanted ? ranked.filter((r) => normalizeForSearch(r.item.label) === wanted) : [];
    const list = [...exact, ...ranked.filter((r) => !exact.includes(r))].slice(0, MAX_RESULTS);
    return create ? [...list, { item: create, match: NO_MATCH }] : list;
  }, [entries, text, create]);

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
  const run = (entry: Entry | undefined) => {
    if (!entry) return;
    ui.update((s) => ({
      palette: null,
      ...(entry.commandId ? { recentCommands: pushRecent(s.recentCommands, entry.commandId, MAX_RECENT_COMMANDS) } : {}),
    }));
    entry.run();
  };
  const choose = (index: number) => run(ranked[index]?.item);

  const label = mode === "commands" ? "Paleta de comandos" : mode === "headings" ? "Buscar títulos" : "Abrir documento";
  const placeholder =
    mode === "commands"
      ? "Digite um comando"
      : mode === "headings"
        ? "Buscar título em todos os documentos"
        : "Buscar documento pelo nome (> comandos, # títulos)";
  const nothing =
    mode === "commands" ? "Nenhum comando encontrado" : mode === "headings" ? "Nenhum título encontrado" : "Nenhum documento encontrado";

  return (
    <div className="fixed inset-0 z-40" onMouseDown={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="mx-auto mt-[8vh] flex max-h-[60vh] w-[min(620px,94vw)] flex-col overflow-hidden rounded-floating border border-line bg-elevated shadow-floating"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          aria-label={label}
          aria-controls="mo-palette-list"
          aria-activedescendant={ranked[active] ? `mo-palette-${active}` : undefined}
          className="h-11 shrink-0 border-b border-line bg-transparent px-4 text-fg outline-none placeholder:text-faint"
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
            else if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, ranked.length - 1));
            else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
            else if (e.key === "Enter" && e.shiftKey && create) run(create);
            else if (e.key === "Enter") choose(active);
            else return;
            e.preventDefault();
          }}
        />
        <div ref={listRef} id="mo-palette-list" role="listbox" aria-label={label} className="min-h-0 overflow-y-auto p-1">
          {ranked.length === 0 && <p className="px-3 py-3 text-muted">{nothing}</p>}
          {ranked.map(({ item, match }, index) => {
            const previous = ranked[index - 1]?.item.group;
            // Grupos só sem busca, e só quando há mais de um.
            const heading = empty && item.group && item.group !== previous && (index > 0 || ranked.some((r) => r.item.group !== item.group));
            return (
              <Fragment key={item.key}>
                {heading && (
                  <div role="presentation" className="px-3 pb-1 pt-2 text-small font-medium text-faint">
                    {item.group}
                  </div>
                )}
                <div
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
              </Fragment>
            );
          })}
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
