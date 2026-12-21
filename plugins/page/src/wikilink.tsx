import { createReactInlineContentSpec } from "@blocknote/react";
import type { EditorContext, LinkRef, ResolvedLink, Workspace } from "@morphea/plugin-api";
import { useCallback, useRef, useSyncExternalStore, type ReactElement } from "react";
import { WIKILINK_TYPE } from "./keys";

/** O que o link precisa do app: vem do editor aberto (cada Página registra o seu). */
export interface LinkHost {
  readonly workspace: Workspace;
  readonly node: EditorContext["node"];
}

/** Editor → app. O BlockNote desenha o link fora da árvore React da Página. */
export const linkHosts = new WeakMap<object, LinkHost>();

const OFFLINE: ResolvedLink = { status: "missing", name: "" };

function useResolved(host: LinkHost | undefined, link: LinkRef): ResolvedLink {
  const cache = useRef<{ key: string; value: ResolvedLink } | null>(null);
  const subscribe = useCallback(
    (cb: () => void) => (host ? host.workspace.onDocumentsChange(cb) : () => undefined),
    [host],
  );
  // Mesmo objeto enquanto nada muda, senão o React entra em laço.
  return useSyncExternalStore(subscribe, () => {
    const value = host ? host.workspace.resolveLink(link) : { ...OFFLINE, name: link.name };
    const key = `${value.status}|${value.id ?? ""}|${value.name}`;
    if (cache.current?.key !== key) cache.current = { key, value };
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
      const found = useResolved(host, link);
      const resolved: ResolvedLink = here ? { status: "ok", name: "" } : found;
      const targetName = resolved.status === "ok" ? resolved.name : name || resolved.name;
      const shown = here ? heading : heading ? `${targetName} › ${heading}` : targetName;
      const label = alias || shown;
      const hint = here
        ? `Ir para “${heading}”`
        : resolved.status === "ok"
          ? `Abrir “${shown}”`
          : resolved.status === "trashed"
            ? `“${targetName}” está na lixeira`
            : `“${targetName}” ainda não existe: clique para criar`;
      const follow = async () => {
        if (!host) return;
        const id = await host.workspace.followLink(link, host.node);
        if (!id || id === target || here) return;
        const now = host.workspace.resolveLink({ target: id, name });
        props.updateInlineContent({ type: WIKILINK_TYPE, props: { target: id, name: now.name, alias, heading } });
      };
      return (
        <span
          className="mo-wikilink"
          data-status={resolved.status}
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
