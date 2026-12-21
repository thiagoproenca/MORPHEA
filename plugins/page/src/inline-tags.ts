import { createExtension } from "@blocknote/core";
import { findTags } from "@morphea/plugin-api";
import { Plugin, PluginKey, type EditorState } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";

type PMNode = EditorState["doc"];

const KEY = new PluginKey<DecorationSet>("morphea-inline-tags");

/** Onde estão as `#tags` do documento, fora de código (ADR-048). */
function decorate(doc: PMNode): DecorationSet {
  const found: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (node.type.spec.code) return false;
    // O texto do bloco inteiro, com cada link pronto como um caractere, para as posições baterem.
    const text = node.textBetween(0, node.content.size, undefined, "\ufffc");
    for (const t of findTags(text)) {
      found.push(Decoration.inline(pos + 1 + t.start, pos + 1 + t.end, { class: "mo-tag", "data-tag": t.tag }));
    }
    return false;
  });
  return DecorationSet.create(doc, found);
}

/**
 * `#tag` escrita na Página (ADR-048): aparece como tag e, ao clicar, abre a
 * busca pelos documentos com ela, como no Obsidian. Para editar a tag, o
 * cursor entra pelas setas ou clicando logo depois dela.
 */
export function inlineTags(open: (tag: string) => void) {
  return createExtension(() => ({
    key: "morphea-inline-tags",
    prosemirrorPlugins: [
      new Plugin<DecorationSet>({
        key: KEY,
        state: {
          init: (_, state) => decorate(state.doc),
          apply: (tr, old) => (tr.docChanged ? decorate(tr.doc) : old),
        },
        props: {
          decorations: (state) => KEY.getState(state),
          handleDOMEvents: {
            mousedown(_view, event) {
              if (event.button !== 0 || event.shiftKey) return false;
              const tag = (event.target as Element | null)?.closest?.(".mo-tag")?.getAttribute("data-tag");
              if (!tag) return false;
              event.preventDefault();
              open(tag);
              return true;
            },
          },
        },
      }),
    ],
  }))();
}
