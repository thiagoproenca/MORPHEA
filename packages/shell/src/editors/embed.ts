import type { TreeNode } from "@morphea/core";
import type { Disposable, EditorInstance, LinkRef } from "@morphea/plugin-api";
import { documentAssets } from "../assets/assets";
import { followLink } from "../knowledge/follow";
import type { LinkIndex } from "../knowledge/link-index";
import { resolveLink } from "../knowledge/links";
import type { WorkbenchServices } from "../workbench/services";

/**
 * Documento embutido (`![[Nome]]`, ADR-041): um cabeçalho com o nome, que
 * segue o link ao clicar, e o conteúdo só para leitura, do tipo do documento
 * (`embed`), ou o editor em modo leitura. Acompanha renomear, lixeira e
 * troca de alvo.
 */
export function mountEmbed(
  services: WorkbenchServices,
  links: LinkIndex,
  container: HTMLElement,
  link: LinkRef,
  from: TreeNode,
): Disposable {
  const { session, host, workspace } = services;
  const doc = container.ownerDocument;
  const root = doc.createElement("div");
  root.className = "mo-embed";
  root.setAttribute("role", "group");
  const header = doc.createElement("button");
  header.type = "button";
  header.className = "mo-embed-header";
  const body = doc.createElement("div");
  body.className = "mo-embed-body";
  root.append(header, body);
  container.append(root);

  let disposed = false;
  let mountedId: string | null = null;
  let current: { instance: EditorInstance | null; release(): Promise<void> } | null = null;

  const unmount = () => {
    current?.instance?.dispose();
    void current?.release();
    current = null;
    mountedId = null;
    body.replaceChildren();
  };

  const message = (text: string) => {
    unmount();
    const p = doc.createElement("p");
    p.className = "mo-embed-message";
    p.textContent = text;
    body.append(p);
  };

  header.addEventListener("click", () => void followLink(services, links, link, from));

  const refresh = () => {
    if (disposed) return;
    const tree = session.tree.resolved();
    const here = !link.target && !link.name;
    const resolved = here ? { status: "ok" as const, id: from.id, name: from.name } : resolveLink(tree, link);
    const name = resolved.status === "ok" ? resolved.name : link.name || resolved.name;
    const label = link.heading ? `${here ? "" : `${name} › `}${link.heading}` : name;
    header.textContent = label;
    header.title = resolved.status === "ok" ? `Abrir “${label}”` : "";
    root.setAttribute("aria-label", `Embutido: ${label}`);
    root.dataset.status = resolved.status;

    if (resolved.status === "missing") return message(`“${name}” ainda não existe. Clique no nome para criar.`);
    if (resolved.status === "trashed") return message(`“${name}” está na lixeira. Clique no nome para restaurar.`);
    const id = resolved.id as string;
    // Um documento dentro dele mesmo não teria fim.
    if (id === from.id && !link.heading) return message("Um documento não pode ser embutido nele mesmo.");
    if (id === mountedId) return;
    unmount();
    mountedId = id;
    const node = tree.nodes.get(id);
    const type = host.documentTypes.get(node?.docType ?? "");
    if (!node || !type) return message("Não há como mostrar este tipo de documento aqui.");
    const loading = { instance: null as EditorInstance | null, release: async () => undefined as void };
    current = loading;
    void session.openDocument(id).then(
      (handle) => {
        if (disposed || current !== loading) {
          void handle.release();
          return;
        }
        loading.release = () => handle.release();
        const assets = documentAssets(services.assets, services.ui.toast);
        try {
          loading.instance = type.embed
            ? type.embed(body, {
                doc: handle.doc,
                node,
                workspace,
                ...(assets ? { assets } : {}),
                ...(link.heading ? { heading: link.heading } : {}),
              })
            : type.mount(body, { doc: handle.doc, node, readOnly: true, workspace, ...(assets ? { assets } : {}) });
        } catch {
          message("Não foi possível mostrar este documento.");
        }
      },
      () => message("Não foi possível abrir este documento."),
    );
  };

  refresh();
  const stop = session.tree.events.on("tree.changed", refresh);
  return {
    dispose: () => {
      disposed = true;
      stop();
      unmount();
      root.remove();
    },
  };
}
