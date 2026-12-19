// @vitest-environment jsdom
import { BlockNoteEditor } from "@blocknote/core";
import { Y } from "@morphea/plugin-api";
import { afterEach, describe, expect, it } from "vitest";
import { pageText } from "../src/content";
import { pageEditorOptions } from "../src/options";
import { FRAGMENT_KEY } from "../src/schema";

const mounted: BlockNoteEditor<any, any, any>[] = [];

function open(doc: Y.Doc) {
  const editor = BlockNoteEditor.create(pageEditorOptions(doc, "Teste"));
  const el = document.createElement("div");
  document.body.appendChild(el);
  editor.mount(el);
  mounted.push(editor);
  return editor;
}

afterEach(() => {
  for (const e of mounted.splice(0)) e.unmount();
  document.body.innerHTML = "";
});

describe("editor da Página sobre o Y.Doc do núcleo", () => {
  it("o que se edita vai para o documento, e volta ao reabrir", () => {
    const doc = new Y.Doc();
    let updates = 0;
    doc.on("update", () => updates++);
    const editor = open(doc);
    const first = editor.document[0];
    if (!first) throw new Error("documento sem bloco inicial");
    editor.insertBlocks(
      [
        { type: "heading", props: { level: 1 }, content: "Banco de Dados" },
        { type: "checkListItem", content: "Revisar a prova" },
      ],
      first,
      "before",
    );
    expect(updates).toBeGreaterThan(0);
    expect(pageText(doc.getXmlFragment(FRAGMENT_KEY)).lines).toEqual(["Banco de Dados", "Revisar a prova"]);

    // Como se o arquivo fosse gravado e lido de novo.
    const reopened = new Y.Doc();
    Y.applyUpdate(reopened, Y.encodeStateAsUpdate(doc));
    const again = open(reopened);
    expect(again.document.map((b) => b.type).slice(0, 2)).toEqual(["heading", "checkListItem"]);
  });

  it("abrir uma Página vazia não muda o documento", () => {
    const doc = new Y.Doc();
    let updates = 0;
    doc.on("update", () => updates++);
    open(doc);
    expect(updates).toBe(0);
  });
});
