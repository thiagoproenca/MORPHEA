import { TreeError, type ContainerKind, type NodeId, type ParentId, type ResolvedTree, type TreeNode } from "@morphea/core";
import { ChevronRight, ChevronsRight, ChevronsUpDown, FilePenLine, FilePlus, FolderPlus, ListCollapse, PackagePlus, Plus } from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
} from "react";
import { ContextMenu, type MenuItem } from "../workbench/ContextMenu";
import { createLabel, defaultDocumentType, NOTE_DOCUMENT_TYPE } from "../workbench/doc-types";
import { Icon, useServices, useTree, useUi, type WorkbenchServices } from "../workbench/services";
import { canImport, creatableTypes, importFiles, pickAndImport } from "../assets/import";
import { IconPicker } from "../header/IconPicker";
import { ItemIcon } from "../header/ItemIcon";

interface Row {
  readonly node: TreeNode;
  readonly depth: number;
}

/** Linhas visíveis, em ordem, conforme as pastas abertas. */
function visibleRows(tree: ResolvedTree, expanded: ReadonlySet<string>): Row[] {
  const out: Row[] = [];
  const visit = (parent: ParentId, depth: number) => {
    for (const node of tree.childrenOf.get(parent) ?? []) {
      out.push({ node, depth });
      if (node.kind !== "document" && expanded.has(node.id)) visit(node.id, depth + 1);
    }
  };
  visit(null, 0);
  return out;
}

const DEFAULT_NAMES: Record<ContainerKind, string> = { folder: "Nova pasta", project: "Novo projeto" };

/** Tipo criado pelo botão "Nova página" e pela página associada. */
function defaultDocType(services: WorkbenchServices): string | undefined {
  return defaultDocumentType(services.host)?.id;
}

export function Explorer(): ReactElement {
  const services = useServices();
  const { session, ui } = services;
  const tree = useTree();
  const expanded = useUi((s) => s.expanded);
  const rows = useMemo(() => visibleRows(tree, expanded), [tree, expanded]);
  const [selected, setSelected] = useState<NodeId | null>(null);
  const [renaming, setRenaming] = useState<NodeId | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [iconPicker, setIconPicker] = useState<{ id: NodeId; anchor: DOMRect } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const report = (error: unknown) => {
    ui.toast(error instanceof TreeError ? error.message : "Não foi possível concluir a ação", "error");
  };

  /** Pasta onde criar itens novos: a selecionada, ou a pasta do item selecionado. */
  const targetParent = (): ParentId => {
    if (!selected) return null;
    const node = tree.nodes.get(selected);
    if (!node) return null;
    return node.kind === "document" ? (tree.parentOf.get(node.id) ?? null) : node.id;
  };

  const create = (kind: ContainerKind | "document", parentId: ParentId = targetParent(), type?: string) => {
    try {
      let node: TreeNode;
      if (kind === "document") {
        const docType = type ?? defaultDocType(services);
        if (!docType) {
          ui.toast("Nenhum tipo de documento instalado", "error");
          return;
        }
        node = session.tree.createDocument({ name: "Sem título", docType, parentId });
      } else {
        node = session.tree.createStructure({ kind, name: DEFAULT_NAMES[kind], parentId });
      }
      if (parentId) ui.toggleExpanded(parentId, true);
      setSelected(node.id);
      setRenaming(node.id);
    } catch (error) {
      report(error);
    }
  };

  // Excluir vai para a lixeira e pode ser desfeito: não pede confirmação (ADR-027).
  const remove = (node: TreeNode) => {
    try {
      session.tree.moveToTrash(node.id);
      setSelected(null);
      ui.toast(`“${node.name}” foi para a lixeira`, "info", {
        label: "Desfazer",
        run: () => {
          try {
            session.tree.restore(node.id);
          } catch (error) {
            report(error);
          }
        },
      });
    } catch (error) {
      report(error);
    }
  };

  const activate = (node: TreeNode, pin: boolean) => {
    setSelected(node.id);
    if (node.kind === "document") services.openDocument(node.id, { preview: !pin });
    // Pasta e projeto só abrem ou fecham; a nota fica no botão do fim da linha.
    else ui.toggleExpanded(node.id);
  };

  const openMenu = (event: MouseEvent, node: TreeNode | null) => {
    event.preventDefault();
    if (node) setSelected(node.id);
    const parent: ParentId = node ? (node.kind === "document" ? (tree.parentOf.get(node.id) ?? null) : node.id) : null;
    const items: MenuItem[] = [
      ...creatableTypes(services.host).map(
        (t): MenuItem => ({ label: createLabel(t), icon: t.icon, run: () => create("document", parent, t.id) }),
      ),
      ...(canImport(services.host)
        ? [{ label: "Importar arquivo…", icon: "file-up", run: () => pickAndImport(services, parent) } as MenuItem]
        : []),
      { label: "Nova pasta", icon: "folder-plus", run: () => create("folder", parent) },
      { label: "Novo projeto", icon: "package-plus", run: () => create("project", parent) },
    ];
    if (node) {
      items.push({ separator: true });
      if (node.kind === "document") {
        items.push(
          { label: "Abrir ao lado", icon: "columns-2", run: () => services.openDocument(node.id, { split: true }) },
          {
            label: node.icon ? "Trocar ícone…" : "Adicionar ícone…",
            icon: "face-slightly-smiling",
            run: () => setIconPicker({ id: node.id, anchor: new DOMRect(event.clientX, event.clientY, 0, 0) }),
          },
        );
      } else {
        const hasNote = tree.noteOf.has(node.id);
        items.push(
          hasNote
            ? { label: "Abrir página associada", icon: "chevrons-right", shortcut: "Alt+Enter", run: () => noteAction(services, tree, node.id) }
            : {
                label: "Criar página associada",
                icon: "plus",
                shortcut: "Alt+Enter",
                disabled: !defaultDocType(services),
                run: () => noteAction(services, tree, node.id),
              },
        );
        if (hasNote) {
          items.push({ label: "Desassociar nota", icon: "link-off", run: () => tryRun(() => session.tree.detachNote(node.id)) });
        }
      }
      items.push(
        { label: "Renomear", icon: "pencil", shortcut: "F2", run: () => setRenaming(node.id) },
        { label: "Mover para a lixeira", icon: "trash", shortcut: "Delete", run: () => remove(node) },
      );
    }
    setMenu({ x: event.clientX, y: event.clientY, items });
  };

  const tryRun = (fn: () => void) => {
    try {
      fn();
    } catch (error) {
      report(error);
    }
  };

  // Teclado no estilo VS Code.
  const onKeyDown = (event: KeyboardEvent) => {
    if (renaming) return;
    const index = rows.findIndex((r) => r.node.id === selected);
    const row = rows[index];
    const move = (to: number) => {
      const next = rows[Math.max(0, Math.min(rows.length - 1, to))];
      if (next) setSelected(next.node.id);
    };
    switch (event.key) {
      case "ArrowDown":
        move(index + 1);
        break;
      case "ArrowUp":
        move(index < 0 ? 0 : index - 1);
        break;
      case "ArrowRight":
        if (row && row.node.kind !== "document") {
          if (!expanded.has(row.node.id)) ui.toggleExpanded(row.node.id, true);
          else move(index + 1);
        }
        break;
      case "ArrowLeft":
        if (row) {
          if (row.node.kind !== "document" && expanded.has(row.node.id)) ui.toggleExpanded(row.node.id, false);
          else {
            const parent = tree.parentOf.get(row.node.id);
            if (parent) setSelected(parent);
          }
        }
        break;
      case "Enter":
        // Alt+Enter numa pasta ou projeto: o mesmo que o botão da nota.
        if (row && event.altKey && row.node.kind !== "document") noteAction(services, tree, row.node.id);
        else if (row) activate(row.node, true);
        break;
      case "F2":
        if (row) setRenaming(row.node.id);
        break;
      case "Delete":
        if (row) remove(row.node);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  // Mantém o item selecionado à vista.
  useEffect(() => {
    if (!selected) return;
    listRef.current?.querySelector(`[data-id="${CSS.escape(selected)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  // Arrastar e soltar: sobre pasta ou projeto entra nele; sobre documento fica antes dele.
  const onDrop = (event: DragEvent, target: TreeNode | null) => {
    event.preventDefault();
    event.stopPropagation();
    setDropTarget(null);
    // Arquivos do computador: viram itens do Space (ADR-040), na pasta do alvo.
    if (event.dataTransfer.files.length > 0 && !event.dataTransfer.types.includes("application/x-morphea-node")) {
      const parent: ParentId = !target ? null : target.kind === "document" ? (tree.parentOf.get(target.id) ?? null) : target.id;
      void importFiles(services, [...event.dataTransfer.files], parent).then((ids) => {
        if (parent) ui.toggleExpanded(parent, true);
        const [first] = ids;
        if (first) setSelected(first);
      });
      return;
    }
    const id = event.dataTransfer.getData("application/x-morphea-node");
    if (!id || id === target?.id) return;
    tryRun(() => {
      if (!target) session.tree.move(id, null);
      else if (target.kind === "document") {
        session.tree.move(id, tree.parentOf.get(target.id) ?? null, { beforeId: target.id });
      } else {
        session.tree.move(id, target.id);
        ui.toggleExpanded(target.id, true);
      }
    });
  };

  const allowDrop = (event: DragEvent, key: string) => {
    const files = event.dataTransfer.types.includes("Files");
    if (!event.dataTransfer.types.includes("application/x-morphea-node") && !files) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = files ? "copy" : "move";
    if (dropTarget !== key) setDropTarget(key);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-bar shrink-0 items-center gap-1 px-3">
        <span className="min-w-0 flex-1 truncate text-small font-semibold uppercase tracking-wide text-muted">Explorador</span>
        <ToolbarButton label="Nova página" onClick={() => create("document")}>
          <FilePlus size={16} strokeWidth={1.75} />
        </ToolbarButton>
        {services.host.documentTypes.get(NOTE_DOCUMENT_TYPE) && (
          <ToolbarButton label="Nova nota" onClick={() => create("document", undefined, NOTE_DOCUMENT_TYPE)}>
            <FilePenLine size={16} strokeWidth={1.75} />
          </ToolbarButton>
        )}
        <ToolbarButton label="Nova pasta" onClick={() => create("folder")}>
          <FolderPlus size={16} strokeWidth={1.75} />
        </ToolbarButton>
        <ToolbarButton label="Novo projeto" onClick={() => create("project")}>
          <PackagePlus size={16} strokeWidth={1.75} />
        </ToolbarButton>
        <ToolbarButton label="Recolher tudo" onClick={() => ui.update({ expanded: new Set() })}>
          <ListCollapse size={16} strokeWidth={1.75} />
        </ToolbarButton>
      </div>
      <div
        ref={listRef}
        role="tree"
        aria-label="Projetos, pastas e documentos"
        tabIndex={0}
        className={`min-h-0 flex-1 overflow-y-auto pb-6 outline-none ${dropTarget === "root" ? "bg-accent-subtle" : ""}`}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => openMenu(e, null)}
        onDragOver={(e) => allowDrop(e, "root")}
        onDragLeave={() => setDropTarget(null)}
        onDrop={(e) => onDrop(e, null)}
        onFocus={() => {
          if (!selected && rows[0]) setSelected(rows[0].node.id);
        }}
      >
        {rows.length === 0 ? (
          <EmptyTree onCreate={create} />
        ) : (
          rows.map(({ node, depth }) => (
            <TreeRow
              key={node.id}
              node={node}
              depth={depth}
              tree={tree}
              expanded={expanded.has(node.id)}
              selected={selected === node.id}
              renaming={renaming === node.id}
              dropping={dropTarget === node.id}
              onActivate={activate}
              onToggle={() => ui.toggleExpanded(node.id)}
              onContextMenu={openMenu}
              onRename={(name) => {
                setRenaming(null);
                if (name !== null && name.trim() !== "" && name !== node.name) tryRun(() => session.tree.rename(node.id, name));
              }}
              onDragOver={(e) => allowDrop(e, node.id)}
              onDrop={(e) => onDrop(e, node)}
            />
          ))
        )}
      </div>
      <SpaceSwitcher />
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
      {iconPicker && (
        <IconPicker
          anchor={iconPicker.anchor}
          hasIcon={tree.nodes.get(iconPicker.id)?.icon !== undefined}
          onPick={(icon) => tryRun(() => session.tree.setIcon(iconPicker.id, icon))}
          onRemove={() => tryRun(() => session.tree.setIcon(iconPicker.id, null))}
          onClose={() => setIconPicker(null)}
        />
      )}
    </div>
  );
}

function TreeRow(props: {
  node: TreeNode;
  depth: number;
  tree: ResolvedTree;
  expanded: boolean;
  selected: boolean;
  renaming: boolean;
  dropping: boolean;
  onActivate(node: TreeNode, pin: boolean): void;
  onToggle(): void;
  onContextMenu(event: MouseEvent, node: TreeNode): void;
  onRename(name: string | null): void;
  onDragOver(event: DragEvent): void;
  onDrop(event: DragEvent): void;
}): ReactElement {
  const { node, depth, tree, expanded } = props;
  const { host } = useServices();
  const isContainer = node.kind !== "document";
  const hasNote = isContainer && tree.noteOf.has(node.id);
  const icon =
    node.kind === "project"
      ? "box"
      : node.kind === "folder"
        ? expanded
          ? "folder-open"
          : "folder"
        : (host.documentTypes.get(node.docType ?? "")?.icon ?? "file");
  return (
    <div
      role="treeitem"
      aria-selected={props.selected}
      aria-expanded={isContainer ? expanded : undefined}
      aria-level={depth + 1}
      data-id={node.id}
      draggable={!props.renaming}
      onDragStart={(e) => {
        e.dataTransfer.setData("application/x-morphea-node", node.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={props.onDragOver}
      onDrop={props.onDrop}
      onClick={() => props.onActivate(node, false)}
      onDoubleClick={() => props.onActivate(node, true)}
      onContextMenu={(e) => {
        e.stopPropagation();
        props.onContextMenu(e, node);
      }}
      className={[
        "group flex h-row cursor-default select-none items-center gap-1.5 pr-2",
        props.selected ? "bg-active text-fg" : "text-fg hover:bg-hover",
        props.dropping ? "outline outline-1 -outline-offset-1 outline-accent" : "",
      ].join(" ")}
      style={{ paddingLeft: 8 + depth * 14 }}
    >
      <span
        className={`flex w-4 shrink-0 justify-center text-faint ${isContainer ? "" : "invisible"}`}
        onClick={(e) => {
          e.stopPropagation();
          props.onToggle();
        }}
      >
        <ChevronRight size={14} strokeWidth={2} className={`transition-transform duration-fast ${expanded ? "rotate-90" : ""}`} />
      </span>
      {/* Projeto e pasta nunca têm ícone próprio: o padrão mostra o que são (ADR-038). */}
      <ItemIcon icon={node.kind === "document" ? node.icon : undefined} fallback={icon} className={node.kind === "project" ? "text-accent" : "text-muted"} />
      {props.renaming ? (
        <RenameInput initial={node.name} onDone={props.onRename} />
      ) : (
        <span className={`min-w-0 flex-1 truncate ${node.kind === "project" ? "font-medium" : ""}`}>{node.name}</span>
      )}
      {isContainer && !props.renaming && (
        <NoteButton structureId={node.id} name={node.name} hasNote={hasNote} tree={tree} emphasize={props.selected} />
      )}
    </div>
  );
}

function RenameInput({ initial, onDone }: { initial: string; onDone(name: string | null): void }): ReactElement {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (value: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(value);
  };
  return (
    <input
      ref={ref}
      defaultValue={initial}
      aria-label="Novo nome"
      className="min-w-0 flex-1 rounded-control border border-accent bg-editor px-1 text-fg outline-none"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(e.currentTarget.value);
        if (e.key === "Escape") finish(null);
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  );
}

function EmptyTree({ onCreate }: { onCreate(kind: "document" | ContainerKind): void }): ReactElement {
  return (
    <div className="flex flex-col gap-2 px-4 py-6 text-muted">
      <p>Este Space está vazio.</p>
      <button type="button" className="text-left text-accent hover:underline" onClick={() => onCreate("document")}>
        Criar um documento
      </button>
      <button type="button" className="text-left text-accent hover:underline" onClick={() => onCreate("project")}>
        Criar um projeto
      </button>
    </div>
  );
}

/**
 * Nota associada de uma estrutura (ADR-017): abre a que existe ou cria uma.
 * Devolve false se não há tipo de documento para criar a nota.
 */
function noteAction(services: WorkbenchServices, tree: ResolvedTree, structureId: ParentId): boolean {
  const existing = tree.noteOf.get(structureId);
  if (existing) {
    services.openDocument(existing);
    return true;
  }
  const docType = defaultDocType(services);
  if (!docType) {
    services.ui.toast("Nenhum tipo de documento instalado para criar a página", "error");
    return false;
  }
  try {
    const note = services.session.tree.attachNote(structureId, { docType });
    services.openDocument(note.id);
    return true;
  } catch (error) {
    services.ui.toast(error instanceof TreeError ? error.message : "Não foi possível criar a página", "error");
    return false;
  }
}

/**
 * Botão no fim da linha de pasta, projeto ou Space: "»" abre a nota associada,
 * "+" cria uma. O "»" fica sempre à vista, porque mostra que a nota existe;
 * o "+" aparece ao passar o mouse ou com a linha selecionada, para a árvore
 * não ficar cheia de botões.
 */
function NoteButton(props: {
  structureId: ParentId;
  name: string;
  hasNote: boolean;
  tree: ResolvedTree;
  emphasize?: boolean;
}): ReactElement {
  const services = useServices();
  const label = props.hasNote ? `Abrir a página de “${props.name}”` : `Criar página associada a “${props.name}”`;
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      tabIndex={-1}
      onClick={(e) => {
        e.stopPropagation();
        noteAction(services, props.tree, props.structureId);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      className={[
        // A linha já fica com bg-hover sob o mouse (e bg-active selecionada): o botão
        // usa um tom acima do fundo dela, senão o quadrado some no fundo.
        "ml-auto flex h-5 w-5 shrink-0 items-center justify-center rounded-control hover:text-fg",
        props.emphasize ? "hover:bg-line-strong" : "hover:bg-active",
        props.hasNote ? "text-muted" : "text-faint",
        props.hasNote || props.emphasize ? "" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
      ].join(" ")}
    >
      {props.hasNote ? <ChevronsRight size={14} strokeWidth={2} /> : <Plus size={14} strokeWidth={2} />}
    </button>
  );
}

function SpaceSwitcher(): ReactElement {
  const { session, switchSpace } = useServices();
  const tree = useTree();
  return (
    <div className="group flex h-bar shrink-0 items-center gap-1 border-t border-line pr-2">
      <button
        type="button"
        onClick={switchSpace}
        title="Trocar de Space"
        className="flex h-full min-w-0 flex-1 items-center gap-2 pl-3 text-left hover:bg-hover"
      >
        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-space" />
        <span className="min-w-0 flex-1 truncate font-medium">{session.name}</span>
        <ChevronsUpDown size={14} className="shrink-0 text-faint" />
      </button>
      <NoteButton structureId={null} name={session.name} hasNote={tree.noteOf.has(null)} tree={tree} />
    </div>
  );
}

export function ToolbarButton(props: {
  label: string;
  onClick(): void;
  active?: boolean;
  children: ReactElement;
}): ReactElement {
  return (
    <button
      type="button"
      title={props.label}
      aria-label={props.label}
      aria-pressed={props.active}
      onClick={props.onClick}
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-control ${
        props.active ? "bg-active text-fg" : "text-muted hover:bg-hover hover:text-fg"
      }`}
    >
      {props.children}
    </button>
  );
}
