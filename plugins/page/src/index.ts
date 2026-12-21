import { definePlugin, type EditorContext, type EditorInstance } from "@morphea/plugin-api";
import { pageToMarkdown } from "./markdown";
import { mountPageEmbed } from "./preview";
import { pageText, renameHeadingLinks, renameLinks, retargetLinks } from "./content";
import { FRAGMENT_KEY } from "./keys";
import { fold } from "./link-menu";

export { FRAGMENT_KEY } from "./keys";
export { pageText, retargetLinks, type PageText } from "./content";

/**
 * O editor (BlockNote e React, perto de 1 MB) só é baixado quando a primeira
 * Página abre: o app começa mais leve. Enquanto carrega, a instância guarda
 * os pedidos e repassa depois.
 */
function mountLazily(container: HTMLElement, context: EditorContext): EditorInstance {
  let instance: EditorInstance | null = null;
  let disposed = false;
  let wantsFocus = false;
  let wantsHeading: string | null = null;
  const loading = import("./editor").then(({ mountPageEditor }) => {
    if (disposed) return;
    instance = mountPageEditor(container, context);
    if (wantsFocus) instance.focus?.();
    // O editor desenha no próximo quadro: o título só existe na tela depois.
    if (wantsHeading !== null) {
      const heading = wantsHeading;
      requestAnimationFrame(() => instance?.reveal?.(heading));
    }
  });
  return {
    focus: () => {
      if (instance) instance.focus?.();
      else wantsFocus = true;
    },
    reveal: (heading: string) => {
      if (instance?.reveal) return instance.reveal(heading);
      // Ainda carregando: confere no Yjs se o título existe e vai até ele depois.
      const wanted = fold(heading);
      if (!pageText(context.doc.getXmlFragment(FRAGMENT_KEY)).headings.some((h) => fold(h) === wanted)) return false;
      wantsHeading = heading;
      return true;
    },
    insertText: (text: string) => {
      if (instance) instance.insertText?.(text);
      else void loading.then(() => instance?.insertText?.(text));
    },
    dispose: () => {
      disposed = true;
      instance?.dispose();
    },
  };
}

export default definePlugin({
  manifest: {
    id: "page",
    name: "Página",
    version: "0.1.0",
    minApiVersion: "0.2.11",
    description: "Documentos em blocos, como no Notion: títulos, listas, tarefas, código, citações e tabelas.",
    author: "MORPHÈA",
  },
  activate(context) {
    context.registerDocumentType({
      id: "page",
      title: "Página",
      icon: "file-text",
      createLabel: "Nova página",
      mount: mountLazily,
      // `![[Página]]` dentro de outra: desenho só para leitura, sem o editor (ADR-041).
      embed: mountPageEmbed,
      exporter: {
        extension: "md",
        mimeType: "text/markdown;charset=utf-8",
        run: (doc, _node, context) => pageToMarkdown(doc.getXmlFragment(FRAGMENT_KEY), context),
      },
      index: (doc) => {
        const { lines, headings, headingIds, blocks, tags, links } = pageText(doc.getXmlFragment(FRAGMENT_KEY));
        return { text: lines.join("\n"), headings, headingIds, blocks, tags, links };
      },
      retargetLinks: (doc, from, to) => retargetLinks(doc.getXmlFragment(FRAGMENT_KEY), from, to),
      renameLinks: (doc, rename) => renameLinks(doc.getXmlFragment(FRAGMENT_KEY), rename),
      renameHeadingLinks: (doc, rename) => renameHeadingLinks(doc.getXmlFragment(FRAGMENT_KEY), rename),
    });
  },
});
