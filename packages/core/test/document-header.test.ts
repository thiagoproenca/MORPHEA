import { describe, expect, it } from "vitest";
import { TreeError } from "../src/tree/errors";
import { makeTree } from "./helpers";

describe("ícone (ADR-038)", () => {
  it("só documentos têm ícone; projeto e pasta mostram se são projeto ou pasta", () => {
    const { tree } = makeTree();
    const project = tree.createStructure({ kind: "project", name: "BD" });
    const doc = tree.createDocument({ name: "Aula", docType: "page", parentId: project.id });
    expect(() => tree.setIcon(project.id, "emoji:🗄️")).toThrow(TreeError);
    expect(tree.setIcon(doc.id, "emoji:📘").icon).toBe("emoji:📘");
  });
});

describe("opções do documento (ADR-038)", () => {
  it("largura, texto, fonte e bloqueio vão e voltam ao padrão, sem contar como edição", () => {
    const { tree, tick } = makeTree();
    const doc = tree.createDocument({ name: "Aula", docType: "page" });
    tick();
    const set = tree.setDisplay(doc.id, { fullWidth: true, smallText: true, font: "serif", locked: true });
    expect(set).toMatchObject({ fullWidth: true, smallText: true, font: "serif", locked: true });
    expect(set.editedAt).toBeUndefined();
    expect(set.updatedAt).toBeGreaterThan(doc.updatedAt);
    const back = tree.setDisplay(doc.id, { fullWidth: false, font: null, locked: false });
    expect(back).not.toHaveProperty("fullWidth");
    expect(back).not.toHaveProperty("font");
    expect(back).not.toHaveProperty("locked");
    expect(back.smallText).toBe(true);
    // Nada mudou: nada gravado.
    expect(tree.setDisplay(doc.id, { smallText: true })).toBe(tree.get(doc.id));
  });

  it("só documentos; fonte desconhecida é recusada", () => {
    const { tree } = makeTree();
    const folder = tree.createStructure({ kind: "folder", name: "Provas" });
    const doc = tree.createDocument({ name: "Aula", docType: "page" });
    expect(() => tree.setDisplay(folder.id, { fullWidth: true })).toThrow(TreeError);
    expect(() => tree.setDisplay(doc.id, { font: "comic" as never })).toThrow("Fonte inválida");
  });
});

describe("visibilidade das propriedades (ADR-038)", () => {
  it("vale para o Space; sistema começa oculto, o resto no painel; o padrão não é gravado", () => {
    const { tree, store } = makeTree();
    expect(tree.propertyVisibility("status")).toBe("panel");
    expect(tree.propertyVisibility("$created")).toBe("hidden");
    tree.setPropertyVisibility("status", "pinned");
    tree.setPropertyVisibility("$edited", "pinned");
    expect(tree.propertyVisibility("status")).toBe("pinned");
    expect(tree.propertyVisibility("$edited")).toBe("pinned");
    tree.setPropertyVisibility("status", "panel");
    expect([...store.propertyVisibilities().keys()]).toEqual(["$edited"]);
    expect(() => tree.setPropertyVisibility("status", "sumida" as never)).toThrow(TreeError);
  });

  it('"$" no começo é reservado ao sistema', () => {
    const { tree } = makeTree();
    const doc = tree.createDocument({ name: "Aula", docType: "page" });
    expect(() => tree.setProperty(doc.id, "$created", "x")).toThrow("não pode começar com $");
    expect(() => tree.setPropertyVisibility("$outra", "pinned")).toThrow(TreeError);
  });
});

describe("capa (ADR-040)", () => {
  it("anexo ou cor, posição de 0 a 100, só em documentos; tirar apaga a posição", () => {
    const { tree } = makeTree();
    const doc = tree.createDocument({ name: "Aula", docType: "page" });
    const folder = tree.createStructure({ kind: "folder", name: "Provas" });
    const ref = `asset:${"c".repeat(64)}`;
    expect(tree.setCover(doc.id, ref, 140)).toMatchObject({ cover: ref, coverY: 100 });
    expect(tree.setCover(doc.id, "color:ocean")).toMatchObject({ cover: "color:ocean", coverY: 100 });
    expect(tree.setCover(doc.id, "color:ocean", 50)).not.toHaveProperty("coverY");
    expect(() => tree.setCover(doc.id, "https://x.org/a.png")).toThrow(TreeError);
    expect(() => tree.setCover(folder.id, "color:ocean")).toThrow(TreeError);
    const removed = tree.setCover(doc.id, null);
    expect(removed).not.toHaveProperty("cover");
    expect(removed.editedAt).toBeDefined();
  });
});
