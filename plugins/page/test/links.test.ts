// @vitest-environment jsdom
import { BlockNoteEditor } from "@blocknote/core";
import { blocksToYXmlFragment } from "@blocknote/core/yjs";
import { Y, type DocumentSummary } from "@morphea/plugin-api";
import { describe, expect, it } from "vitest";
import { pageText, retargetLinks } from "../src/content";
import { fold, linkChoices } from "../src/link-menu";
import { FRAGMENT_KEY, pageSchema } from "../src/schema";

function pageWithLinks(): Y.Doc {
  const editor = BlockNoteEditor.create({ schema: pageSchema });
  const doc = new Y.Doc();
  blocksToYXmlFragment(
    editor,
    [
      { type: "paragraph", content: ["Veja ", { type: "wikilink", props: { target: "p1", name: "Prova 1" } }, " antes."] },
      { type: "bulletListItem", content: [{ type: "wikilink", props: { target: "", name: "Prova 3" } }] },
      { type: "paragraph", content: [{ type: "wikilink", props: { target: "p1", name: "Prova 1" } }] },
    ] as never,
    doc.getXmlFragment(FRAGMENT_KEY),
  );
  return doc;
}

describe("wikilinks no Yjs da Página", () => {
  it("são lidos na ordem, e o nome entra no texto da linha", () => {
    const { links, lines } = pageText(pageWithLinks().getXmlFragment(FRAGMENT_KEY));
    expect(links).toEqual([{ target: "p1", name: "Prova 1" }, { name: "Prova 3" }, { target: "p1", name: "Prova 1" }]);
    expect(lines[0]).toBe("Veja Prova 1 antes.");
  });

  it("reapontar troca só os links daquele alvo, numa transação", () => {
    const doc = pageWithLinks();
    let updates = 0;
    doc.on("update", () => updates++);
    expect(retargetLinks(doc.getXmlFragment(FRAGMENT_KEY), "p1", "p9")).toBe(2);
    expect(updates).toBe(1);
    expect(pageText(doc.getXmlFragment(FRAGMENT_KEY)).links.map((l) => l.target)).toEqual(["p9", undefined, "p9"]);
    expect(retargetLinks(doc.getXmlFragment(FRAGMENT_KEY), "nada", "p9")).toBe(0);
  });
});

describe("menu [[", () => {
  const docs: DocumentSummary[] = [
    { id: "a", name: "Cálculo II", docType: "page", path: "" },
    { id: "b", name: "Prova de Cálculo", docType: "page", path: "Provas" },
    { id: "c", name: "Banco de Dados", docType: "page", path: "" },
    { id: "self", name: "Cálculo — resumo", docType: "page", path: "" },
  ];

  it("busca sem acento, quem começa com o texto vem antes, e sem o próprio documento", () => {
    expect(fold("  CÁLCULO ")).toBe("calculo");
    const choices = linkChoices(docs, "calculo", "self");
    expect(choices.map((c) => c.target)).toEqual(["a", "b", ""]);
    expect(choices.at(-1)).toEqual({ target: "", name: "calculo", path: "" });
  });

  it("nome exato não oferece link pendente; colchetes de fechar são ignorados", () => {
    expect(linkChoices(docs, "Banco de Dados]]", "self").map((c) => c.target)).toEqual(["c"]);
  });

  it("sem texto, lista os documentos e nenhum link pendente", () => {
    expect(linkChoices(docs, "", "self").every((c) => c.target !== "")).toBe(true);
  });
});
