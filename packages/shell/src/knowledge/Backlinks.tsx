import type { NodeId } from "@morphea/core";
import { useCallback, useSyncExternalStore, type ReactElement } from "react";
import { Icon, useServices, useTree, useUi } from "../workbench/services";
import { pathOf } from "./links";
import { ItemIcon } from "../header/ItemIcon";

/** Revisão do índice de links; re-renderiza quando algum link muda. */
function useLinkRevision(): number {
  const { links } = useServices();
  const subscribe = useCallback((cb: () => void) => links.onChange(cb), [links]);
  return useSyncExternalStore(subscribe, () => links.revision);
}

/**
 * Painel de backlinks (Knowledge, ADR-005): documentos que apontam para o da
 * aba ativa, com quantas vezes. Fica no painel direito.
 */
export function Backlinks(): ReactElement {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-bar shrink-0 items-center px-3">
        <h2 className="text-small font-semibold uppercase tracking-wide text-muted">Backlinks</h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <BacklinksList />
      </div>
    </div>
  );
}

function BacklinksList(): ReactElement {
  const services = useServices();
  const tree = useTree();
  useLinkRevision();
  const active: NodeId | null = useUi((s) => s.activeDoc);
  const node = active ? tree.nodes.get(active) : undefined;

  if (!node) return <p className="px-3 py-2 text-muted">Abra um documento para ver o que aponta para ele.</p>;
  const items = services.links
    .backlinks(node.id, tree)
    .map((b) => ({ ...b, node: tree.nodes.get(b.source) }))
    .filter((b) => b.node !== undefined)
    .sort((a, b) => (a.node?.name ?? "").localeCompare(b.node?.name ?? "", "pt-BR"));

  if (items.length === 0) {
    return (
      <p className="px-3 py-2 text-muted">
        Nada aponta para “{node.name}” ainda. Numa Página, digite <kbd className="font-mono">[[</kbd> para criar um link.
      </p>
    );
  }
  return (
    <ul className="px-1 pb-2" aria-label={`Documentos que apontam para “${node.name}”`}>
      {items.map(({ source, count, node: from }) => {
        const path = pathOf(tree, source);
        const icon =
          from?.kind === "project"
            ? "package"
            : from?.kind === "folder"
              ? "folder"
              : (services.host.documentTypes.get(from?.docType ?? "")?.icon ?? "file");
        // Um projeto ou pasta aponta por uma propriedade de link: abre a página associada dele.
        const open = () => {
          if (from?.kind === "document") return services.openDocument(source);
          const note = tree.noteOf.get(source);
          if (note) services.openDocument(note);
          else services.ui.toast(`O link está numa propriedade de “${from?.name}”, que não tem página associada`);
        };
        return (
          <li key={source}>
            <button
              type="button"
              onClick={open}
              className="flex w-full items-start gap-2 rounded-control px-2 py-1.5 text-left hover:bg-hover"
            >
              <ItemIcon icon={from?.icon} fallback={icon} className="mt-0.5 text-muted" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-fg">{from?.name}</span>
                {path && <span className="block truncate text-small text-faint">{path}</span>}
              </span>
              {count > 1 && <span className="shrink-0 text-small text-faint">{count}×</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
