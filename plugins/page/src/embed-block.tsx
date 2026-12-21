import { createReactBlockSpec } from "@blocknote/react";
import type { LinkRef } from "@morphea/plugin-api";
import { useEffect, useRef, type ReactElement } from "react";
import { EMBED_TYPE, WEB_EMBED_TYPE } from "./keys-embed";
import { webAddress } from "./typed-links";
import { linkHosts } from "./wikilink";

/**
 * Bloco `![[Nome]]` (ADR-041): guarda o alvo como o wikilink (ID, nome visto
 * e título) e pede ao app para mostrar o documento dentro dele.
 */
export const embedBlock = createReactBlockSpec(
  {
    type: EMBED_TYPE,
    propSchema: {
      target: { default: "" },
      name: { default: "" },
      heading: { default: "" },
    },
    content: "none",
  },
  {
    render: function Embed(props): ReactElement {
      const { target, name, heading } = props.block.props;
      const host = linkHosts.get(props.editor);
      const ref = useRef<HTMLDivElement>(null);
      // `![[https://…]]` de antes da correção: é um site, então vira o bloco de site (ADR-042).
      const web = target ? null : webAddress(heading ? `${name}#${heading}` : name);
      useEffect(() => {
        if (web && props.editor.isEditable) {
          props.editor.updateBlock(props.block, { type: WEB_EMBED_TYPE, props: { url: web, mode: "embed" } } as never);
        }
      }, [web, props.editor, props.block]);
      useEffect(() => {
        const el = ref.current;
        if (web) return;
        if (!el || !host?.workspace.mountEmbed) return;
        const link: LinkRef = { ...(target ? { target } : {}), name, ...(heading ? { heading } : {}) };
        const mounted = host.workspace.mountEmbed(el, link, host.node);
        return () => mounted.dispose();
      }, [host, target, name, heading, web]);
      return <div ref={ref} className="mo-page-embed-block" contentEditable={false} />;
    },
  },
);
