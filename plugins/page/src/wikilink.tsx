import { createReactInlineContentSpec } from "@blocknote/react";
import type { EditorContext, LinkRef, ResolvedLink, Workspace } from "@morphea/plugin-api";
import { useCallback, useRef, useSyncExternalStore, type ReactElement } from "react";
import { shorten } from "./link-menu";
import { webAddress } from "./typed-links";
import { WIKILINK_TYPE } from "./keys";

/** O que o link precisa do app: vem do editor aberto (cada Página registra o seu). */
export interface LinkHost {
  readonly workspace: Workspace;
  readonly node: EditorContext["node"];
}

/** Editor → app. O BlockNote desenha o link fora da árvore React da Página. */
export const linkHosts = new WeakMap<object, LinkHost>();

const OFFLINE: ResolvedLink = { status: "missing", name: "" };

/** Situação do link e, para `[[Nome#^id]]`, o texto atual do bloco (`null` se ele sumiu). */
interface Seen {
  readonly resolved: ResolvedLink;
  readonly block?: string | null;
}

function useResolved(host: LinkHost | undefined, link: LinkRef): Seen {
  const cache = useRef<{ key: string; value: Seen } | null>(null);
  const subscribe = useCallback(
    (cb: () => void) => (host ? host.workspace.onDocumentsChange(cb) : () => undefined),
    [host],
  );
  // Mesmo objeto enquanto nada muda, senão o React entra em laço.
  return useSyncExternalStore(subscribe, () => {
    const here = !link.target && !link.name;
    const resolved = here
      ? ({ status: "ok", name: "" } as ResolvedLink)
      : host
        ? host.workspace.resolveLink(link)
        : { ...OFFLINE, name: link.name };
    let block: string | null | undefined;
    if (link.heading?.startsWith("^")) {
      const docId = here ? host?.node.id : resolved.id;
      const id = link.heading.slice(1);
      block = (docId && host?.workspace.blocksOf?.(docId).find((b) => b.id === id)?.text) ?? null;
    }
    const key = `${resolved.status}|${resolved.id ?? ""}|${resolved.name}|${block ?? (block === null ? "\u0000" : "")}`;
    if (cache.current?.key !== key) cache.current = { key, value: { resolved, ...(block !== undefined ? { block } : {}) } };
    return cache.current.value;
  });
}

/**
 * Wikilink da Página (ADR-028): guarda o ID do alvo e o nome visto ao criar.
 * Mostra o nome atual do alvo, então renomear não quebra nada. Sem alvo, ou
 * com o alvo na lixeira, aparece apagado; clicar segue o fluxo do app.
 */
export const wikilinkSpec = createReactInlineContentSpec(
  {
    type: WIKILINK_TYPE,
    propSchema: {
      target: { default: "" },
      name: { default: "" },
      /** Texto mostrado no lugar do nome, como `[[Nome|texto]]` no Obsidian. */
      alias: { default: "" },
      /** Título dentro do alvo, como `[[Nome#Título]]` (API 0.2.5). */
      heading: { default: "" },
    },
    content: "none",
  },
  {
    render: function Wikilink(props): ReactElement {
      const { target, name, alias, heading } = props.inlineContent.props;
      const host = linkHosts.get(props.editor);
      const link: LinkRef = { ...(target ? { target } : {}), name, ...(heading ? { heading } : {}) };
      // `[[#Título]]`: um título desta página, sempre existe enquanto ela existe.
      const here = !target && !name && heading !== "";
      const { resolved, block } = useResolved(host, link);
      const targetName = resolved.status === "ok" ? resolved.name : name || resolved.name;
      // `[[Nome#^id]]` (ADR-046): mostra o começo do texto atual do bloco.
      const inside = block === undefined ? heading : block === null ? "bloco removido" : `“${shorten(block)}”`;
      const shown = here ? inside : heading ? `${targetName} › ${inside}` : targetName;
      const label = alias || shown;
      // `[[https://…]]` de antes da correção: abre o site, não cria uma página com esse nome.
      const web = target ? null : webAddress(heading ? `${name}#${heading}` : name);
      const hint = web
        ? `Abrir ${web} no navegador`
        : here
        ? `Ir para ${block === undefined ? `“${heading}”` : "o bloco"}`
        : resolved.status === "ok"
          ? `Abrir “${shown}”`
          : resolved.status === "trashed"
            ? `“${targetName}” está na lixeira`
            : `“${targetName}” ainda não existe: clique para criar`;
      const follow = async () => {
        if (!host) return;
        if (web) {
          host.workspace.openExternal?.(web);
          return;
        }
        const id = await host.workspace.followLink(link, host.node);
        if (!id || id === target || here) return;
        const now = host.workspace.resolveLink({ target: id, name });
        props.updateInlineContent({ type: WIKILINK_TYPE, props: { target: id, name: now.name, alias, heading } });
      };
      return (
        <span
          className="mo-wikilink"
          data-status={web ? "ok" : block === null ? "missing" : resolved.status}
          data-target={target || undefined}
          role="link"
          title={hint}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault();
            void follow();
          }}
        >
          {label}
        </span>
      );
    },
  },
);
