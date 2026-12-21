import type { BlockNoteEditor } from "@blocknote/core";
import { createReactBlockSpec } from "@blocknote/react";
import { useState, type ReactElement } from "react";
import { WEB_EMBED_TYPE } from "./keys-embed";
import { parseWebUrl, siteOf, webEmbed } from "./providers";
import { linkHosts } from "./wikilink";

/** Permissões do quadro: o site roda, mas isolado do app (sem acesso a ele). */
const SANDBOX = "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation allow-forms";

/**
 * Site, vídeo ou mapa de fora (ADR-042), como no Notion: "embed" mostra a
 * página num quadro; "card" mostra domínio, ícone e endereço. Um botão troca.
 */
export const webEmbedBlock = createReactBlockSpec(
  {
    type: WEB_EMBED_TYPE,
    propSchema: {
      url: { default: "" },
      mode: { default: "embed", values: ["embed", "card"] as const },
    },
    content: "none",
  },
  {
    render: function WebEmbed(props): ReactElement {
      const { url, mode } = props.block.props;
      const editable = props.editor.isEditable;
      const host = linkHosts.get(props.editor);
      const open = (href: string) => host?.workspace.openExternal?.(href) ?? window.open(href, "_blank", "noopener,noreferrer");
      const set = (next: Partial<{ url: string; mode: "embed" | "card" }>) =>
        props.editor.updateBlock(props.block, { props: { ...props.block.props, ...next } });
      const parsed = parseWebUrl(url);

      // Como no Notion: confirmado o endereço, o cursor desce para a linha de baixo (criada se faltar).
      const submitted = (href: string, m: "embed" | "card") => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- o bloco de baixo é de outro tipo
        const editor = props.editor as unknown as BlockNoteEditor<any, any, any>;
        editor.updateBlock(props.block, { props: { ...props.block.props, url: href, mode: m } });
        let next = editor.getNextBlock(props.block.id);
        if (!next) {
          editor.insertBlocks([{ type: "paragraph" }], props.block.id, "after");
          next = editor.getNextBlock(props.block.id);
        }
        if (next) {
          editor.setTextCursorPosition(next, "start");
          editor.focus();
        }
      };

      if (!parsed) return <AddressForm editable={editable} mode={mode} onSubmit={submitted} />;

      const site = siteOf(parsed);
      const toggle = editable && (
        <button type="button" className="mo-web-action" onClick={() => set({ mode: mode === "embed" ? "card" : "embed" })}>
          {mode === "embed" ? "Mostrar como cartão" : "Mostrar a página aqui"}
        </button>
      );

      if (mode === "card") {
        return (
          <div className="mo-web-card" contentEditable={false}>
            <button type="button" className="mo-web-card-main" onClick={() => open(parsed.href)} title={`Abrir ${parsed.href} no navegador`}>
              <img
                className="mo-web-favicon"
                src={`https://${parsed.hostname}/favicon.ico`}
                alt=""
                referrerPolicy="no-referrer"
                onError={(e) => (e.currentTarget.style.visibility = "hidden")}
              />
              <span className="mo-web-card-text">
                <span className="mo-web-site">{site}</span>
                <span className="mo-web-url">{parsed.href}</span>
              </span>
            </button>
            {toggle}
          </div>
        );
      }

      const embed = webEmbed(parsed);
      return (
        <div className="mo-web-embed" contentEditable={false}>
          <div
            className="mo-web-frame"
            style={embed.aspect ? { aspectRatio: String(embed.aspect) } : { height: `${embed.height ?? 480}px` }}
          >
            <iframe
              src={embed.src}
              title={embed.provider ? `${embed.provider}: ${site}` : site}
              sandbox={SANDBOX}
              allow="fullscreen; encrypted-media; picture-in-picture; clipboard-write; autoplay"
              referrerPolicy="strict-origin-when-cross-origin"
              loading="lazy"
            />
          </div>
          <div className="mo-web-footer">
            <span className="mo-web-site">{embed.provider || site}</span>
            {!embed.provider && <span className="mo-web-hint">Em branco? O site não permite ser embutido: use o cartão.</span>}
            <span className="mo-web-spacer" />
            <button type="button" className="mo-web-action" onClick={() => open(parsed.href)}>
              Abrir no navegador
            </button>
            {toggle}
          </div>
        </div>
      );
    },
  },
);

function AddressForm(props: { editable: boolean; mode: "embed" | "card"; onSubmit(url: string, mode: "embed" | "card"): void }): ReactElement {
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  if (!props.editable) return <div className="mo-web-empty">Embed sem endereço</div>;
  const submit = (mode: "embed" | "card") => {
    const parsed = parseWebUrl(value);
    if (!parsed) {
      setInvalid(true);
      return;
    }
    props.onSubmit(parsed.href, mode);
  };
  return (
    <div className="mo-web-form" contentEditable={false}>
      <input
        autoFocus
        type="url"
        aria-label="Endereço para embutir"
        placeholder="Cole o endereço: YouTube, Google Maps, Spotify, Figma ou um site"
        value={value}
        onChange={(e) => {
          setValue(e.currentTarget.value);
          setInvalid(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit(props.mode);
          }
        }}
      />
      <button type="button" className="mo-web-primary" onClick={() => submit("embed")}>
        Embutir
      </button>
      <button type="button" className="mo-web-action" onClick={() => submit("card")}>
        Cartão
      </button>
      {invalid && <span className="mo-web-error">Use um endereço da web (https://…)</span>}
    </div>
  );
}
