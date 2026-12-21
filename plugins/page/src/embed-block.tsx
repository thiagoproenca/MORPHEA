import { createReactBlockSpec } from "@blocknote/react";
import type { LinkRef } from "@morphea/plugin-api";
import { useEffect, useRef, type ReactElement } from "react";
import { EMBED_TYPE } from "./keys-embed";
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
      useEffect(() => {
        const el = ref.current;
        if (!el || !host?.workspace.mountEmbed) return;
        const link: LinkRef = { ...(target ? { target } : {}), name, ...(heading ? { heading } : {}) };
        const mounted = host.workspace.mountEmbed(el, link, host.node);
        return () => mounted.dispose();
      }, [host, target, name, heading]);
      return <div ref={ref} className="mo-page-embed-block" contentEditable={false} />;
    },
  },
);
