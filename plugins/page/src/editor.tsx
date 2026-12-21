/// <reference path="./css.d.ts" />
import { BlockNoteView } from "@blocknote/ariakit";
import "@blocknote/ariakit/style.css";
import type { BlockNoteEditor } from "@blocknote/core";
import { filterSuggestionItems, insertOrUpdateBlockForSlashMenu } from "@blocknote/core";
import {
  getDefaultReactSlashMenuItems,
  SuggestionMenuController,
  useCreateBlockNote,
  type DefaultReactSuggestionItem,
} from "@blocknote/react";
import type { EditorContext, EditorInstance } from "@morphea/plugin-api";
import { useEffect, useState, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import "./page.css";
import { fold, linkChoices, shorten } from "./link-menu";
import { pageEditorOptions } from "./options";
import { linkHosts } from "./wikilink";
import { WIKILINK_TYPE } from "./keys";
import { EMBED_TYPE, WEB_EMBED_TYPE } from "./keys-embed";
import { siteOf } from "./providers";
import { inlineTags } from "./inline-tags";
import { typedLinks, webAddress } from "./typed-links";
import type { pageSchema } from "./schema";

type PageEditor = BlockNoteEditor<typeof pageSchema.blockSchema, typeof pageSchema.inlineContentSchema, typeof pageSchema.styleSchema>;

type Scheme = "light" | "dark";

/** Tema do app (o AppearanceController marca `data-theme` na raiz). */
function currentScheme(doc: Document): Scheme {
  return doc.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function useScheme(doc: Document): Scheme {
  const [scheme, setScheme] = useState(() => currentScheme(doc));
  useEffect(() => {
    const observer = new MutationObserver(() => setScheme(currentScheme(doc)));
    observer.observe(doc.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, [doc]);
  return scheme;
}

function Page(props: { context: EditorContext; onEditor(editor: PageEditor): void }): ReactElement {
  const { context } = props;
  const editor = useCreateBlockNote(pageEditorOptions(context.doc, context.node.name, context.assets), [context.doc]);
  // O link é desenhado pelo BlockNote fora desta árvore: acha o app por aqui.
  linkHosts.set(editor, { workspace: context.workspace, node: context.node });
  useEffect(() => props.onEditor(editor), [editor, props]);
  // `[[Nome]]` e `![[Nome]]` digitados até o fim viram link e embed, como no Obsidian.
  // Registrado depois de criar: a opção `extensions` na criação atrapalha o editor.
  useEffect(() => {
    const extension = typedLinks({
      documents: () => context.workspace.documents(),
      self: () => context.node.id,
      headingsOf: (id) => context.workspace.headingsOf?.(id) ?? [],
      embed: (instance, link) =>
        link.web
          ? insertWebEmbed(instance as PageEditor, link.web, false)
          : insertEmbed(instance as PageEditor, { target: link.target, name: link.name, heading: link.heading }, false),
    });
    // `#tag` no texto: destaque e clique abre a busca (ADR-048).
    const tags = inlineTags((tag) => context.workspace.searchTag?.(tag));
    editor.registerExtension(extension);
    editor.registerExtension(tags);
    return () => {
      editor.unregisterExtension("morphea-typed-links");
      editor.unregisterExtension("morphea-inline-tags");
    };
  }, [editor, context]);
  // O nome do documento muda pelo título ou pelo Explorador: o rótulo do editor acompanha.
  useEffect(() => {
    const label = () => {
      const name = context.workspace.documents().find((d) => d.id === context.node.id)?.name;
      if (name) editor.domElement?.setAttribute("aria-label", name);
    };
    label();
    return context.workspace.onDocumentsChange(label);
  }, [editor, context]);
  const scheme = useScheme(document);
  const linkItems = async (query: string): Promise<DefaultReactSuggestionItem[]> => {
    // "![[" é embed (ADR-041): o menu é o mesmo, o "!" antes do "[[" decide.
    const embed = blockText(editor).includes(`![[${query}`);
    // Um endereço da web (`https://…`) é um site, não uma página com esse nome (ADR-042).
    const bar = query.indexOf("|");
    const web = webAddress(bar >= 0 ? query.slice(0, bar) : query);
    if (web) {
      const alias = bar >= 0 ? query.slice(bar + 1).trim() : "";
      const site = siteOf(new URL(web));
      return [
        {
          title: embed ? `Embutir “${site}”` : `Link para o site “${alias || site}”`,
          subtext: embed ? "Site, vídeo ou mapa" : web,
          onItemClick: () => {
            if (embed) insertWebEmbed(editor, web);
            else editor.insertInlineContent([{ type: "link", href: web, content: alias || web }, " "] as never);
          },
        },
      ];
    }
    const choices = linkChoices(
      context.workspace.documents(),
      query,
      context.node.id,
      (id) => context.workspace.headingsOf?.(id) ?? [],
      (id) => context.workspace.blocksOf?.(id) ?? [],
    );
    // Embutir um bloco sozinho não existe (ADR-046): só documentos e títulos.
    return (embed ? choices.filter((c) => !c.blockText) : choices).map((choice) => {
      const inside = choice.blockText ? `“${shorten(choice.blockText)}”` : choice.heading;
      const what = inside ? `${choice.name ? `${choice.name} › ` : ""}${inside}` : choice.name;
      return {
        title: embed
          ? `Embutir “${what}”`
          : choice.viaAlias
            ? choice.viaAlias
            : inside
              ? `${what}${choice.alias ? `, mostrando “${choice.alias}”` : ""}`
              : `${choice.target ? choice.name : `Link para “${choice.name}”`}${choice.alias ? `, mostrando “${choice.alias}”` : ""}`,
        subtext: choice.viaAlias
          ? `Apelido de “${choice.name}”`
          : choice.blockText
          ? choice.name
            ? "Bloco"
            : "Bloco desta página"
          : choice.heading
            ? choice.name
              ? "Título"
              : "Título desta página"
            : choice.target
              ? choice.path || "Raiz do Space"
              : "Ainda não existe: a página é criada ao clicar no link",
        onItemClick: () => {
          if (embed) {
            insertEmbed(editor, { target: choice.target, name: choice.name, heading: choice.heading ?? "" });
            return;
          }
          editor.insertInlineContent([
            {
              type: WIKILINK_TYPE,
              props: { target: choice.target, name: choice.name, alias: choice.alias ?? "", heading: choice.heading ?? "" },
            },
            " ",
          ]);
        },
      };
    });
  };
  return (
    <BlockNoteView editor={editor} theme={scheme} editable={!context.readOnly} slashMenu={false}>
      <SuggestionMenuController triggerCharacter="/" getItems={async (query) => filterSuggestionItems(slashItems(editor), query)} />
      <SuggestionMenuController triggerCharacter="[[" getItems={linkItems} />
    </BlockNoteView>
  );
}

/**
 * Monta a Página num elemento, como pede a API (ADR-021). O React fica
 * dentro do plugin; o shell não sabe que ele existe.
 */
export function mountPageEditor(container: HTMLElement, context: EditorContext): EditorInstance {
  const host = container.ownerDocument.createElement("div");
  host.className = "mo-page";
  container.appendChild(host);
  const root = createRoot(host);
  let editor: PageEditor | null = null;
  root.render(<Page context={context} onEditor={(e) => (editor = e)} />);
  return {
    focus: () => editor?.focus(),
    reveal: (heading: string) => (editor ? revealHeading(editor, heading) : false),
    insertText: (text: string) => {
      if (!editor || context.readOnly) return;
      editor.focus();
      editor.insertInlineContent([text]);
    },
    dispose: () => {
      // Desmontar durante um render do shell gera aviso no React: espera a vez.
      queueMicrotask(() => {
        root.unmount();
        host.remove();
      });
    },
  };
}

/**
 * Vai até o título: cursor no fim dele e a linha no topo da tela (API 0.2.5).
 * Com `^id`, vai até o bloco, no meio da tela, e o destaca por um instante (ADR-046).
 */
function revealHeading(editor: PageEditor, heading: string): boolean {
  if (heading.startsWith("^")) return revealBlock(editor, heading.slice(1));
  const wanted = fold(heading);
  let found: string | null = null;
  editor.forEachBlock((block) => {
    if (found) return false;
    if (block.type !== "heading") return true;
    const text = (Array.isArray(block.content) ? block.content : [])
      .map((c) => ("text" in c ? c.text : c.type === WIKILINK_TYPE ? String((c.props as { name?: string }).name ?? "") : ""))
      .join("");
    if (fold(text) === wanted) found = block.id;
    return !found;
  });
  if (!found) return false;
  editor.setTextCursorPosition(found, "end");
  editor.focus();
  editor.domElement?.querySelector(`[data-id="${CSS.escape(found)}"]`)?.scrollIntoView({ block: "start" });
  return true;
}

function revealBlock(editor: PageEditor, id: string): boolean {
  if (!editor.getBlock(id)) return false;
  editor.setTextCursorPosition(id, "end");
  editor.focus();
  const element = editor.domElement?.querySelector(`[data-id="${CSS.escape(id)}"]`);
  element?.scrollIntoView({ block: "center" });
  if (element instanceof HTMLElement) {
    element.classList.remove("mo-block-flash");
    void element.offsetWidth; // recomeça a animação
    element.classList.add("mo-block-flash");
    setTimeout(() => element.classList.remove("mo-block-flash"), 1600);
  }
  return true;
}

/** Texto do bloco onde está o cursor. */
function blockText(editor: PageEditor): string {
  const content = editor.getTextCursorPosition().block.content;
  return Array.isArray(content) ? content.map((c) => ("text" in c ? c.text : "")).join("") : "";
}

/**
 * Troca o "!" que sobrou do "![[" por um bloco de embed. Num parágrafo que só
 * tinha isso, o bloco vira o embed; senão o embed vem logo depois. Depois dele,
 * uma linha vazia para continuar escrevendo.
 */
export function insertEmbed(
  editor: PageEditor,
  props: { target: string; name: string; heading: string },
  bang = true,
): void {
  insertBlockHere(editor, { type: EMBED_TYPE, props }, bang);
}

/** Um site, vídeo ou mapa embutido no lugar do cursor (ADR-042). */
export function insertWebEmbed(editor: PageEditor, url: string, bang = true): void {
  insertBlockHere(editor, { type: WEB_EMBED_TYPE, props: { url, mode: "embed" } }, bang);
}

/**
 * Põe um bloco (embed) onde está o cursor: no lugar do parágrafo vazio, ou
 * logo abaixo dele, e deixa uma linha nova para continuar escrevendo.
 */
function insertBlockHere(editor: PageEditor, insert: { type: string; props: object }, bang: boolean): void {
  const block = editor.getTextCursorPosition().block;
  const content = Array.isArray(block.content) ? [...block.content] : [];
  const last = content.at(-1);
  // Pelo menu, o "!" do "![[" ficou no texto; digitado até o fim, a regra já o tirou.
  if (bang && last && "text" in last && last.text.endsWith("!")) {
    const text = last.text.slice(0, -1);
    if (text) content[content.length - 1] = { ...last, text };
    else content.pop();
  }
  const empty = content.every((c) => "text" in c && c.text.trim() === "");
  let embed;
  if (empty && block.type === "paragraph") {
    embed = editor.updateBlock(block, { ...insert, content: undefined } as never);
  } else {
    editor.updateBlock(block, { content } as never);
    [embed] = editor.insertBlocks([insert as never], block, "after");
  }
  if (!embed) return;
  const [next] = editor.insertBlocks([{ type: "paragraph" }], embed, "after");
  if (next) editor.setTextCursorPosition(next, "start");
}

/**
 * Menu "/": os blocos do BlockNote mais os do MORPHÈA, junto da mídia:
 * site, vídeo ou mapa embutido, e cartão de link (ADR-042).
 */
function slashItems(editor: PageEditor): DefaultReactSuggestionItem[] {
  const items = getDefaultReactSlashMenuItems(editor);
  const web = (mode: "embed" | "card"): DefaultReactSuggestionItem => ({
    title: mode === "embed" ? "Site, vídeo ou mapa" : "Cartão de link",
    subtext:
      mode === "embed" ? "YouTube, Google Maps, Spotify, Figma ou qualquer site" : "Domínio, ícone e endereço, que abre no navegador",
    aliases: mode === "embed" ? ["embed", "embutir", "site", "video", "youtube", "mapa", "maps", "spotify", "figma"] : ["link", "bookmark", "cartao", "marcador"],
    group: items.find((i) => i.title === "Imagem")?.group ?? "Mídia",
    icon: <span aria-hidden="true">{mode === "embed" ? "🌐" : "🔖"}</span>,
    onItemClick: () => {
      insertOrUpdateBlockForSlashMenu(editor, { type: WEB_EMBED_TYPE, props: { url: "", mode } } as never);
    },
  });
  // Depois do último item do grupo de mídia, para ficarem juntos.
  const media = web("embed").group;
  const last = items.map((i) => i.group).lastIndexOf(media);
  const at = last < 0 ? items.length : last + 1;
  return [...items.slice(0, at), web("embed"), web("card"), ...items.slice(at)];
}
