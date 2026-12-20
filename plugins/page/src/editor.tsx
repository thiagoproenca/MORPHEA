/// <reference path="./css.d.ts" />
import { BlockNoteView } from "@blocknote/ariakit";
import "@blocknote/ariakit/style.css";
import type { BlockNoteEditor } from "@blocknote/core";
import { SuggestionMenuController, useCreateBlockNote, type DefaultReactSuggestionItem } from "@blocknote/react";
import type { EditorContext, EditorInstance } from "@morphea/plugin-api";
import { useEffect, useState, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import "./page.css";
import { linkChoices } from "./link-menu";
import { pageEditorOptions } from "./options";
import { linkHosts } from "./wikilink";
import { WIKILINK_TYPE } from "./keys";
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
  const linkItems = async (query: string): Promise<DefaultReactSuggestionItem[]> =>
    linkChoices(context.workspace.documents(), query, context.node.id).map((choice) => ({
      title: `${choice.target ? choice.name : `Link para “${choice.name}”`}${choice.alias ? `, mostrando “${choice.alias}”` : ""}`,
      subtext: choice.target ? choice.path || "Raiz do Space" : "Ainda não existe: a página é criada ao clicar no link",
      onItemClick: () => {
        editor.insertInlineContent([
          { type: WIKILINK_TYPE, props: { target: choice.target, name: choice.name, alias: choice.alias ?? "" } },
          " ",
        ]);
      },
    }));
  return (
    <BlockNoteView editor={editor} theme={scheme} editable={!context.readOnly}>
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
