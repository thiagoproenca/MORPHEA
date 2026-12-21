import { Y } from "@morphea/plugin-api";
import { describe, expect, it } from "vitest";
import { renameTextLinks } from "../src/index";
import { findLinks, headingRenameEdits, linkAt, openLinkQuery, renameEdits } from "../src/links";

describe("wikilinks no texto puro", () => {
  it("acha [[Nome]] e [[Nome|texto]], sem quebra de linha nem vazio", () => {
    const text = "Ver [[Prova 1]] e [[ Cálculo II | a de cálculo ]].\n[[]] [[a\nb]] [[Sem fim";
    expect(findLinks(text)).toEqual([
      { name: "Prova 1", start: 4, end: 15 },
      { name: "Cálculo II", alias: "a de cálculo", start: 18, end: 49 },
    ]);
  });

  it("acha o link sob o cursor, inclusive nos colchetes", () => {
    const text = "a [[B]] c";
    expect(linkAt(text, 2)?.name).toBe("B");
    expect(linkAt(text, 7)?.name).toBe("B");
    expect(linkAt(text, 8)).toBeUndefined();
  });

  it("renomear troca o nome e mantém o texto depois do |", () => {
    const text = "[[Prova 1]], [[prova 1|a primeira]] e [[Prova 10]]";
    let out = text;
    for (const e of renameEdits(text, "Prova 1", "P1 — modelagem")) out = out.slice(0, e.start) + e.insert + out.slice(e.end);
    expect(out).toBe("[[P1 — modelagem]], [[P1 — modelagem|a primeira]] e [[Prova 10]]");
  });

  it("sabe quando há um [[ aberto antes do cursor", () => {
    expect(openLinkQuery("Ver [[Pro", 9)).toEqual({ start: 4, query: "Pro" });
    expect(openLinkQuery("Ver [[Pro]] e", 13)).toBeUndefined();
    expect(openLinkQuery("[[a\nb", 5)).toBeUndefined();
    expect(openLinkQuery("sem link", 8)).toBeUndefined();
  });
});


describe("renomear links numa Nota", () => {
  it("troca o texto numa só transação e diz quantos", () => {
    const doc = new Y.Doc();
    const text = doc.getText("text");
    text.insert(0, "Ver [[Prova 1]] e [[Prova 1|a primeira]].");
    let updates = 0;
    doc.on("update", () => updates++);
    expect(renameTextLinks(text, "prova 1", "P1")).toBe(2);
    expect(text.toString()).toBe("Ver [[P1]] e [[P1|a primeira]].");
    expect(updates).toBe(1);
    expect(renameTextLinks(text, "Nada", "X")).toBe(0);
  });
});

describe("links para títulos (API 0.2.5)", () => {
  it("[[Nome#Título|texto]] e [[#Título]]", async () => {
    const { findLinks, renameEdits, textHeadings } = await import("../src/links");
    const text = "ver [[Aula 1#Joins|joins]] e [[#Revisão]]\n# Revisão\n## Fórmulas ##\nnão #título";
    expect(findLinks(text).map((l) => [l.name, l.heading, l.alias])).toEqual([
      ["Aula 1", "Joins", "joins"],
      ["", "Revisão", undefined],
    ]);
    expect(renameEdits(text, "Aula 1", "Aula 01")[0]?.insert).toBe("[[Aula 01#Joins|joins]]");
    expect(textHeadings(text).map((h) => h.text)).toEqual(["Revisão", "Fórmulas"]);
  });

  it("menu: # depois do nome lista os títulos daquele documento", async () => {
    const { textLinkChoices } = await import("../src/link-ui");
    const docs = [{ id: "a1", name: "Aula 1", docType: "page", path: "" }];
    const headings = (id: string) => (id === "a1" ? ["Joins", "Subconsultas"] : ["Revisão"]);
    expect(textLinkChoices(docs, "aula#sub", "self", headings).map((c) => c.insert)).toEqual(["[[Aula 1#Subconsultas]]"]);
    expect(textLinkChoices(docs, "#re", "self", headings).map((c) => c.insert)).toEqual(["[[#Revisão]]"]);
  });

  it("menu: #^ depois do nome lista os blocos da Página, buscando pelo texto (ADR-046)", async () => {
    const { textLinkChoices } = await import("../src/link-ui");
    const docs = [{ id: "a1", name: "Aula 1", docType: "page", path: "" }];
    const blocks = (id: string) => (id === "a1" ? [{ id: "b1", text: "Joins internos" }, { id: "b2", text: "Normalização" }] : []);
    const choices = textLinkChoices(docs, "aula#^normaliza", "self", () => [], blocks);
    expect(choices.map((c) => [c.label, c.insert])).toEqual([["Aula 1 › “Normalização”", "[[Aula 1#^b2]]"]]);
    expect(findLinks("ver [[Aula 1#^b2]]")[0]).toMatchObject({ name: "Aula 1", heading: "^b2" });
  });
});

describe("seção da Nota (ADR-041)", () => {
  it("do título até o próximo de nível igual ou maior", async () => {
    const { textSection } = await import("../src/links");
    const fold = (s: string) => s.toLowerCase();
    const text = "intro\n# Joins\na\n## Externas\nb\n# Fim\nc";
    expect(textSection(text, "joins", fold)).toBe("# Joins\na\n## Externas\nb");
    expect(textSection(text, "Externas", fold)).toBe("## Externas\nb");
    expect(textSection(text, undefined, fold)).toBe(text);
    expect(textSection(text, "nada", fold)).toBeNull();
  });
});

describe("título renomeado (ADR-045)", () => {
  it("troca o título nos links que apontam para o documento, mantendo o texto depois do |", () => {
    const text = "Ver [[Aula#Introdução|intro]], [[Outra#Introdução]] e [[aula#introducao]].";
    const edits = headingRenameEdits(text, { from: "Introdução", to: "Visão geral", matches: (l) => l.name.toLowerCase() === "aula" });
    let out = text;
    for (const e of edits) out = out.slice(0, e.start) + e.insert + out.slice(e.end);
    expect(out).toBe("Ver [[Aula#Visão geral|intro]], [[Outra#Introdução]] e [[aula#Visão geral]].");
  });
});

describe("apelidos no menu [[ da Nota (ADR-047)", () => {
  it("o apelido vira [[Nome|Apelido]]", async () => {
    const { textLinkChoices } = await import("../src/link-ui");
    const docs = [{ id: "bd", name: "Banco de Dados", docType: "page", path: "", aliases: ["BD"] }];
    expect(textLinkChoices(docs, "bd", "self")).toEqual([
      { label: "BD", detail: "Apelido de “Banco de Dados”", insert: "[[Banco de Dados|BD]]" },
    ]);
  });
});

describe("tags na Nota (ADR-048)", () => {
  it("acha as #tags fora de código e a tag sob o cursor", async () => {
    const { textTags, tagAt } = await import("../src/links");
    const text = "Aula de #sql\n```\n#naoconta\n```\nrevisar #bd/joins";
    expect(textTags(text)).toEqual(["sql", "bd/joins"]);
    expect(tagAt(text, text.indexOf("#sql") + 2)).toBe("sql");
    expect(tagAt(text, text.indexOf("#naoconta") + 2)).toBeUndefined();
    expect(tagAt(text, 2)).toBeUndefined();
  });
});
