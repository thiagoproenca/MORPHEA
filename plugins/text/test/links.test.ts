import { Y } from "@morphea/plugin-api";
import { describe, expect, it } from "vitest";
import { renameTextLinks } from "../src/index";
import { findLinks, linkAt, openLinkQuery, renameEdits } from "../src/links";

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
