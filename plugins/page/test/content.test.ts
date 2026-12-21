import { BlockNoteEditor } from "@blocknote/core";
import { blocksToYXmlFragment } from "@blocknote/core/yjs";
import { Y } from "@morphea/plugin-api";
import { describe, expect, it } from "vitest";
import { pageText } from "../src/content";
import { FRAGMENT_KEY, pageSchema } from "../src/schema";

function pageDoc(blocks: Parameters<BlockNoteEditor["insertBlocks"]>[0]): Y.Doc {
  const editor = BlockNoteEditor.create({ schema: pageSchema });
  const doc = new Y.Doc();
  blocksToYXmlFragment(editor, blocks as never, doc.getXmlFragment(FRAGMENT_KEY));
  return doc;
}

describe("pageText: lê a Página direto do Yjs", () => {
  it("uma linha por bloco, sem formatação, e os títulos à parte", () => {
    const doc = pageDoc([
      { type: "heading", props: { level: 1 }, content: "Banco de Dados" },
      { type: "paragraph", content: [{ type: "text", text: "Modelagem ", styles: {} }, { type: "text", text: "ER", styles: { bold: true } }] },
      { type: "bulletListItem", content: "Normalização", children: [{ type: "bulletListItem", content: "3FN" }] },
      { type: "checkListItem", props: { checked: true }, content: "Prova 1" },
      { type: "paragraph", content: "" },
      { type: "heading", props: { level: 2 }, content: "Consultas" },
      { type: "codeBlock", props: { language: "sql" }, content: "SELECT * FROM aluno;" },
    ]);
    const { lines, headings } = pageText(doc.getXmlFragment(FRAGMENT_KEY));
    expect(lines).toEqual([
      "Banco de Dados",
      "Modelagem ER",
      "Normalização",
      "3FN",
      "Prova 1",
      "Consultas",
      "SELECT * FROM aluno;",
    ]);
    expect(headings).toEqual(["Banco de Dados", "Consultas"]);
  });

  it("lê o texto das células de tabela", () => {
    const doc = pageDoc([
      {
        type: "table",
        content: {
          type: "tableContent",
          rows: [{ cells: ["Aluno", "Nota"] }, { cells: ["Ana", "9"] }],
        },
      },
    ]);
    expect(pageText(doc.getXmlFragment(FRAGMENT_KEY)).lines).toEqual(["Aluno", "Nota", "Ana", "9"]);
  });

  it("Página vazia não tem texto", () => {
    expect(pageText(new Y.Doc().getXmlFragment(FRAGMENT_KEY))).toEqual({ lines: [], headings: [], headingIds: [], blocks: [], tags: [], links: [] });
  });

  it("o menu de blocos oferece imagem, vídeo, áudio e arquivo (ADR-040)", () => {
    for (const media of ["image", "video", "audio", "file"]) expect(pageSchema.blockSchema).toHaveProperty(media);
    expect(pageSchema.blockSchema).toHaveProperty("table");
    expect(pageSchema.blockSchema).toHaveProperty("checkListItem");
  });
});
