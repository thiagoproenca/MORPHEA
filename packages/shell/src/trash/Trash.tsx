import { TRASH_RETENTION_MS, TreeError, type ResolvedTree, type TreeNode } from "@morphea/core";
import { ChevronRight, RotateCcw, Trash2 } from "lucide-react";
import { useState, type ReactElement } from "react";
import { Icon, useServices, useTree, type WorkbenchServices } from "../workbench/services";

const DAY = 24 * 60 * 60 * 1000;
const relative = new Intl.RelativeTimeFormat("pt-BR", { numeric: "auto" });

/** "hoje", "ontem", "há 3 dias". */
export function trashedAgo(trashedAt: number, now: number): string {
  const days = Math.floor((now - trashedAt) / DAY);
  return days <= 0 ? "hoje" : relative.format(-days, "day");
}

/** Dias até o item ser apagado de vez, no mínimo 0. */
export function daysLeft(trashedAt: number, now: number): number {
  return Math.max(0, Math.ceil((trashedAt + TRASH_RETENTION_MS - now) / DAY));
}

/** Onde o item estava: "Banco de Dados › Provas", ou vazio na raiz. */
export function originPath(tree: ResolvedTree, node: TreeNode): string {
  const names: string[] = [];
  let parent = tree.parentOf.get(node.id) ?? null;
  while (parent !== null) {
    names.unshift(tree.nodes.get(parent)?.name ?? "");
    parent = tree.parentOf.get(parent) ?? null;
  }
  return names.join(" › ");
}

/** Abre um documento da lixeira só para leitura (aba provisória). */
function openFromTrash(services: WorkbenchServices, id: string): void {
  services.openDocument(id, { preview: true, fromTrash: true });
}

/** O que há dentro de uma pasta ou projeto da lixeira, para olhar e abrir. */
function Inside({ parent, depth }: { parent: string; depth: number }): ReactElement {
  const services = useServices();
  const tree = useTree();
  const note = tree.noteOf.get(parent);
  const items = [...(note ? [tree.nodes.get(note)] : []), ...(tree.childrenOf.get(parent) ?? [])].filter(
    (n): n is TreeNode => n !== undefined,
  );
  if (items.length === 0) {
    return (
      <p className="py-1 text-small text-faint" style={{ paddingLeft: `${depth * 16 + 32}px` }}>
        Vazia
      </p>
    );
  }
  return (
    <ul>
      {items.map((n) => (
        <li key={n.id}>
          <button
            type="button"
            disabled={n.kind !== "document"}
            onClick={() => openFromTrash(services, n.id)}
            title={n.kind === "document" ? `Ler “${n.name}”` : undefined}
            className="flex w-full items-center gap-2 rounded-control py-1 pr-2 text-left hover:bg-hover disabled:pointer-events-none"
            style={{ paddingLeft: `${depth * 16 + 8}px` }}
          >
            <Icon
              name={iconFor(n, (t) => services.host.documentTypes.get(t)?.icon)}
              size={16}
              className="shrink-0 text-muted"
            />
            <span className="truncate text-fg">{n.name}</span>
          </button>
          {n.kind !== "document" && <Inside parent={n.id} depth={depth + 1} />}
        </li>
      ))}
    </ul>
  );
}

function iconFor(node: TreeNode, documentIcon: (docType: string) => string | undefined): string {
  if (node.kind === "folder") return "folder";
  if (node.kind === "project") return "package";
  return documentIcon(node.docType ?? "") ?? "file";
}

/**
 * Vista Lixeira (ADR-027): o que foi excluído, com restaurar e apagar de vez.
 * Itens ficam aqui por 30 dias e são apagados ao abrir o Space depois disso.
 */
export function Trash(): ReactElement {
  const services = useServices();
  const { session, ui, host } = services;
  const tree = useTree();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const items = tree.trash;
  const now = Date.now();

  const report = (error: unknown) => {
    ui.toast(error instanceof TreeError ? error.message : "Não foi possível concluir a ação", "error");
  };

  const restore = (node: TreeNode) => {
    try {
      const restored = session.tree.restore(node.id);
      for (const r of restored) {
        let parent = session.tree.resolved().parentOf.get(r.id) ?? null;
        while (parent !== null) {
          ui.toggleExpanded(parent, true);
          parent = session.tree.resolved().parentOf.get(parent) ?? null;
        }
      }
      const outer = restored[0];
      const extra = outer && outer.id !== node.id ? ` junto com “${outer.name}”, que também estava na lixeira` : "";
      ui.toast(`“${node.name}” foi restaurado${extra}`);
    } catch (error) {
      report(error);
    }
  };

  const purge = async (node: TreeNode) => {
    const inside = session.tree.subtreeIds(node.id).length - 1;
    const ok = await ui.confirm({
      title: `Apagar “${node.name}” de vez?`,
      message:
        inside > 0
          ? `${inside} ${inside === 1 ? "item dentro dele também será apagado" : "itens dentro dele também serão apagados"}. Isso não pode ser desfeito.`
          : "Isso não pode ser desfeito.",
      confirmLabel: "Apagar de vez",
      danger: true,
    });
    if (!ok) return;
    try {
      session.tree.purge(node.id);
    } catch (error) {
      report(error);
    }
  };

  const empty = async () => {
    const ok = await ui.confirm({
      title: "Esvaziar a lixeira?",
      message: `${items.length} ${items.length === 1 ? "item será apagado" : "itens serão apagados"} de vez, com tudo o que estiver dentro deles. Isso não pode ser desfeito.`,
      confirmLabel: "Esvaziar",
      danger: true,
    });
    if (!ok) return;
    try {
      session.tree.emptyTrash();
    } catch (error) {
      report(error);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-bar shrink-0 items-center justify-between gap-2 px-3">
        <h2 className="text-small font-semibold uppercase tracking-wide text-muted">Lixeira</h2>
        <button
          type="button"
          disabled={items.length === 0}
          onClick={() => void empty()}
          className="rounded-control px-1.5 py-0.5 text-small text-muted hover:bg-hover hover:text-danger disabled:pointer-events-none disabled:opacity-50"
        >
          Esvaziar
        </button>
      </div>
      {items.length === 0 ? (
        <p className="px-3 py-2 text-muted">
          A lixeira está vazia. O que você excluir fica aqui por 30 dias antes de ser apagado de vez.
        </p>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto px-1 pb-2" aria-label="Itens na lixeira">
          {items.map((node) => {
            const path = originPath(tree, node);
            const at = node.trashedAt ?? now;
            const left = daysLeft(at, now);
            return (
              <li key={node.id}>
                <div className="group flex items-start gap-2 rounded-control px-2 py-1.5 hover:bg-hover">
                  <button
                    type="button"
                    onClick={() => (node.kind === "document" ? openFromTrash(services, node.id) : toggle(node.id))}
                    aria-expanded={node.kind === "document" ? undefined : open.has(node.id)}
                    title={node.kind === "document" ? `Ler “${node.name}”` : `Ver o que há em “${node.name}”`}
                    className="flex min-w-0 flex-1 items-start gap-2 text-left"
                  >
                    <Icon
                      name={iconFor(node, (t) => host.documentTypes.get(t)?.icon)}
                      size={16}
                      className="mt-0.5 shrink-0 text-muted"
                    />
                    <span className="block min-w-0 flex-1">
                      <span className="flex items-center gap-1 truncate text-fg" title={node.name}>
                        <span className="truncate">{node.name}</span>
                        {node.kind !== "document" && (
                          <ChevronRight
                            size={14}
                            className={`shrink-0 text-faint transition-transform ${open.has(node.id) ? "rotate-90" : ""}`}
                          />
                        )}
                      </span>
                      <span className="block truncate text-small text-faint" title={path || "Raiz do Space"}>
                        {path || "Raiz do Space"} · {trashedAgo(at, now)}
                        {left <= 7 ? ` · some em ${left} ${left === 1 ? "dia" : "dias"}` : ""}
                      </span>
                    </span>
                  </button>
                  <div className="flex shrink-0 gap-0.5">
                    <button
                      type="button"
                      title="Restaurar"
                      aria-label={`Restaurar “${node.name}”`}
                      onClick={() => restore(node)}
                      className="flex h-6 w-6 items-center justify-center rounded-control text-muted hover:bg-active hover:text-fg"
                    >
                      <RotateCcw size={14} />
                    </button>
                    <button
                      type="button"
                      title="Apagar de vez"
                      aria-label={`Apagar “${node.name}” de vez`}
                      onClick={() => void purge(node)}
                      className="flex h-6 w-6 items-center justify-center rounded-control text-muted hover:bg-active hover:text-danger"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                {node.kind !== "document" && open.has(node.id) && <Inside parent={node.id} depth={1} />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
