// @vitest-environment jsdom
import { BlockNoteEditor } from "@blocknote/core";
import { blocksToYXmlFragment } from "@blocknote/core/yjs";
import { Y, type DocumentSummary } from "@morphea/plugin-api";
import { describe, expect, it } from "vitest";
import { pageText, renameHeadingLinks, renameLinks, retargetLinks } from "../src/content";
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

describe("renomear", () => {
  it("links pendentes com o nome antigo passam a guardar o ID e o nome novo", () => {
    const doc = pageWithLinks();
    expect(renameLinks(doc.getXmlFragment(FRAGMENT_KEY), { id: "p3", from: "prova 3", to: "P3" })).toBe(1);
    expect(pageText(doc.getXmlFragment(FRAGMENT_KEY)).links[1]).toEqual({ target: "p3", name: "P3" });
    // Links com ID não mudam com renomeação: já mostram o nome atual.
    expect(renameLinks(doc.getXmlFragment(FRAGMENT_KEY), { id: "p1", from: "Prova 1", to: "P1" })).toBe(0);
  });
});

describe("renomear título (ADR-045)", () => {
  it("cada título vem com o ID do bloco, que não muda ao editar o texto", () => {
    const editor = BlockNoteEditor.create({ schema: pageSchema });
    const doc = new Y.Doc();
    blocksToYXmlFragment(
      editor,
      [
        { id: "h1", type: "heading", props: { level: 1 }, content: "Introdução" },
        { id: "p1", type: "paragraph", content: "texto" },
        { id: "h2", type: "heading", props: { level: 2 }, content: "Métodos" },
      ] as never,
      doc.getXmlFragment(FRAGMENT_KEY),
    );
    const read = pageText(doc.getXmlFragment(FRAGMENT_KEY));
    expect(read.headings).toEqual(["Introdução", "Métodos"]);
    expect(read.headingIds).toEqual(["h1", "h2"]);
  });

  it("muda o título só nos links que batem (sem acento) e que apontam para o documento certo", () => {
    const editor = BlockNoteEditor.create({ schema: pageSchema });
    const doc = new Y.Doc();
    blocksToYXmlFragment(
      editor,
      [
        { type: "paragraph", content: [{ type: "wikilink", props: { target: "a", name: "Aula", heading: "Introdução" } }] },
        { type: "paragraph", content: [{ type: "wikilink", props: { target: "b", name: "Outra", heading: "Introdução" } }] },
        { type: "paragraph", content: [{ type: "wikilink", props: { target: "", name: "", heading: "introducao" } }] },
        { type: "embed", props: { target: "a", name: "Aula", heading: "Introdução" } },
      ] as never,
      doc.getXmlFragment(FRAGMENT_KEY),
    );
    const fragment = doc.getXmlFragment(FRAGMENT_KEY);
    const changed = renameHeadingLinks(fragment, {
      from: "Introdução",
      to: "Visão geral",
      matches: (l) => l.target === "a" || (!l.target && !l.name),
    });
    expect(changed).toBe(3);
    const headings: string[] = [];
    for (const el of fragment.createTreeWalker(() => true)) {
      if (el instanceof Y.XmlElement && typeof el.getAttribute("heading") === "string") headings.push(el.getAttribute("heading") as string);
    }
    expect(headings).toEqual(["Visão geral", "Introdução", "Visão geral", "Visão geral"]);
  });
});

describe("links para blocos (ADR-046)", () => {
  it("o índice traz os blocos com texto, e #^ no menu busca pelo texto do bloco", () => {
    const editor = BlockNoteEditor.create({ schema: pageSchema });
    const doc = new Y.Doc();
    blocksToYXmlFragment(
      editor,
      [
        { id: "b1", type: "heading", props: { level: 1 }, content: "Joins" },
        { id: "b2", type: "paragraph", content: "Normalização até a 3FN" },
        { id: "b3", type: "paragraph", content: "" },
      ] as never,
      doc.getXmlFragment(FRAGMENT_KEY),
    );
    const blocks = pageText(doc.getXmlFragment(FRAGMENT_KEY)).blocks;
    expect(blocks).toEqual([
      { id: "b1", text: "Joins" },
      { id: "b2", text: "Normalização até a 3FN" },
    ]);
    const docs: DocumentSummary[] = [{ id: "sql", name: "SQL", docType: "page", path: "" }];
    const of = (id: string) => (id === "sql" ? blocks : []);
    expect(linkChoices(docs, "sql#^normaliza", "self", () => [], of)).toEqual([
      { target: "sql", name: "SQL", path: "", heading: "^b2", blockText: "Normalização até a 3FN" },
    ]);
    expect(linkChoices(docs, "#^", "sql", () => [], of).map((c) => [c.target, c.heading])).toEqual([
      ["", "^b1"],
      ["", "^b2"],
    ]);
    expect(linkChoices(docs, "nada#^x", "self", () => [], of)).toEqual([]);
  });
});

describe("apelidos no menu [[ (ADR-047)", () => {
  it("o apelido que bate vira opção para o documento, mostrando o apelido; exato não oferece criar", () => {
    const docs: DocumentSummary[] = [
      { id: "bd", name: "Banco de Dados", docType: "page", path: "", aliases: ["BD", "SGBD"] },
      { id: "bio", name: "Biologia", docType: "page", path: "" },
    ];
    expect(linkChoices(docs, "bd", "self")).toEqual([
      { target: "bd", name: "Banco de Dados", path: "", docType: "page", alias: "BD", viaAlias: "BD" },
      { target: "bd", name: "Banco de Dados", path: "", docType: "page", alias: "SGBD", viaAlias: "SGBD" },
    ]);
    // Bateu pelo nome: o apelido não repete o documento.
    expect(linkChoices(docs, "banco", "self").map((c) => c.viaAlias)).toEqual([undefined, undefined]);
    expect(linkChoices(docs, "bd#", "self", () => ["Joins"])).toEqual([
      { target: "bd", name: "Banco de Dados", path: "", heading: "Joins" },
    ]);
  });
});

describe("tags no texto da Página (ADR-048)", () => {
  it("o índice traz as #tags, fora de bloco de código", () => {
    const editor = BlockNoteEditor.create({ schema: pageSchema });
    const doc = new Y.Doc();
    blocksToYXmlFragment(
      editor,
      [
        { type: "paragraph", content: "Aula de #sql e #bd/joins" },
        { type: "codeBlock", content: "#include <stdio.h>" },
        { type: "heading", props: { level: 2 }, content: "Revisão #prova" },
      ] as never,
      doc.getXmlFragment(FRAGMENT_KEY),
    );
    expect(pageText(doc.getXmlFragment(FRAGMENT_KEY)).tags).toEqual(["sql", "bd/joins", "prova"]);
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

  it("depois do | vem o texto a mostrar", () => {
    const [first, pending] = [linkChoices(docs, "Banco|a disciplina", "self")[0], linkChoices(docs, "Nova|aqui", "self").at(-1)];
    expect(first).toMatchObject({ target: "c", alias: "a disciplina" });
    expect(pending).toEqual({ target: "", name: "Nova", path: "", alias: "aqui" });
  });

  it("sem texto, lista os documentos e nenhum link pendente", () => {
    expect(linkChoices(docs, "", "self").every((c) => c.target !== "")).toBe(true);
  });
});
