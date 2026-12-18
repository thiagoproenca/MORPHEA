import { describe, expect, it } from "vitest";
import { TreeError } from "../src/tree/errors";
import { makeTree, names } from "./helpers";

describe("SpaceTree: criar e listar", () => {
  it("cria projetos, pastas e documentos na ordem de criação", () => {
    const { tree } = makeTree();
    tree.createStructure({ kind: "project", name: "Banco de Dados" });
    tree.createStructure({ kind: "folder", name: "Arquivo" });
    tree.createDocument({ name: "Ideias", docType: "note" });
    expect(names(tree.children())).toEqual(["Banco de Dados", "Arquivo", "Ideias"]);
  });

  it("aceita projeto dentro de pasta e pasta dentro de projeto", () => {
    const { tree } = makeTree();
    const disciplina = tree.createStructure({ kind: "project", name: "Banco de Dados" });
    const provas = tree.createStructure({ kind: "folder", name: "Provas", parentId: disciplina.id });
    const trabalho = tree.createStructure({ kind: "project", name: "Trabalho final", parentId: provas.id });
    expect(tree.ancestors(trabalho.id).map((a) => a.name)).toEqual(["Provas", "Banco de Dados"]);
  });

  it("não deixa um documento conter itens", () => {
    const { tree } = makeTree();
    const doc = tree.createDocument({ name: "Nota", docType: "note" });
    expect(() => tree.createDocument({ name: "Filho", docType: "note", parentId: doc.id })).toThrow(TreeError);
  });

  it("rejeita nome vazio e apara espaços", () => {
    const { tree } = makeTree();
    expect(() => tree.createStructure({ kind: "folder", name: "   " })).toThrow(TreeError);
    expect(tree.createStructure({ kind: "folder", name: "  Listas  " }).name).toBe("Listas");
  });

  it("avisa quem estiver ouvindo quando a árvore muda", () => {
    const { tree } = makeTree();
    const seen: string[][] = [];
    tree.events.on("tree.changed", (e) => seen.push(e.ids));
    const folder = tree.createStructure({ kind: "folder", name: "A" });
    tree.rename(folder.id, "B");
    expect(seen).toEqual([[folder.id], [folder.id]]);
  });
});

describe("SpaceTree: mover e reordenar", () => {
  it("move para outra pasta e para o fim por padrão", () => {
    const { tree } = makeTree();
    const a = tree.createStructure({ kind: "folder", name: "A" });
    const b = tree.createStructure({ kind: "folder", name: "B" });
    tree.createDocument({ name: "x", docType: "note", parentId: b.id });
    const doc = tree.createDocument({ name: "y", docType: "note", parentId: a.id });
    tree.move(doc.id, b.id);
    expect(names(tree.children(b.id))).toEqual(["x", "y"]);
    expect(tree.children(a.id)).toHaveLength(0);
  });

  it("insere antes de um irmão específico", () => {
    const { tree } = makeTree();
    const one = tree.createDocument({ name: "1", docType: "note" });
    tree.createDocument({ name: "2", docType: "note" });
    const three = tree.createDocument({ name: "3", docType: "note" });
    tree.move(three.id, null, { beforeId: one.id });
    expect(names(tree.children())).toEqual(["3", "1", "2"]);
  });

  it("impede mover uma pasta para dentro dela mesma ou de um descendente", () => {
    const { tree } = makeTree();
    const a = tree.createStructure({ kind: "folder", name: "A" });
    const b = tree.createStructure({ kind: "folder", name: "B", parentId: a.id });
    expect(() => tree.move(a.id, a.id)).toThrow(TreeError);
    expect(() => tree.move(a.id, b.id)).toThrow(TreeError);
  });

  it("remove o item com tudo dentro e informa os ids", () => {
    const { tree } = makeTree();
    const a = tree.createStructure({ kind: "project", name: "A" });
    const b = tree.createStructure({ kind: "folder", name: "B", parentId: a.id });
    const doc = tree.createDocument({ name: "d", docType: "note", parentId: b.id });
    const note = tree.attachNote(a.id);
    const removed = tree.remove(a.id);
    expect(new Set(removed)).toEqual(new Set([a.id, b.id, doc.id, note.id]));
    expect(tree.children()).toHaveLength(0);
  });
});

describe("SpaceTree: Notas associadas", () => {
  it("cria a Nota associada sem mostrá-la como item da árvore", () => {
    const { tree } = makeTree();
    const disciplina = tree.createStructure({ kind: "project", name: "Banco de Dados" });
    const note = tree.attachNote(disciplina.id);
    expect(note.name).toBe("Banco de Dados");
    expect(tree.noteOf(disciplina.id)?.id).toBe(note.id);
    expect(tree.children(disciplina.id)).toHaveLength(0);
  });

  it("aceita uma Nota associada para o próprio Space", () => {
    const { tree } = makeTree();
    const note = tree.attachNote(null);
    expect(note.name).toBe("Início");
    expect(tree.noteOf(null)?.id).toBe(note.id);
    expect(tree.children()).toHaveLength(0);
  });

  it("não aceita duas Notas associadas na mesma estrutura", () => {
    const { tree } = makeTree();
    const folder = tree.createStructure({ kind: "folder", name: "Listas" });
    tree.attachNote(folder.id);
    expect(() => tree.attachNote(folder.id)).toThrow(TreeError);
  });

  it("usa um documento existente como Nota associada", () => {
    const { tree } = makeTree();
    const folder = tree.createStructure({ kind: "folder", name: "Listas" });
    const doc = tree.createDocument({ name: "Índice", docType: "note" });
    tree.attachNote(folder.id, { documentId: doc.id });
    expect(tree.noteOf(folder.id)?.id).toBe(doc.id);
    expect(tree.children()).toHaveLength(1);
  });

  it("desassociar transforma a nota num documento comum da mesma pasta", () => {
    const { tree } = makeTree();
    const folder = tree.createStructure({ kind: "folder", name: "Listas" });
    tree.createDocument({ name: "Lista 1", docType: "note", parentId: folder.id });
    const note = tree.attachNote(folder.id);
    tree.detachNote(folder.id);
    expect(tree.noteOf(folder.id)).toBeUndefined();
    expect(names(tree.children(folder.id))).toEqual(["Lista 1", note.name]);
  });

  it("a Nota associada não se move sozinha", () => {
    const { tree } = makeTree();
    const folder = tree.createStructure({ kind: "folder", name: "Listas" });
    const note = tree.attachNote(folder.id);
    expect(() => tree.move(note.id, null)).toThrow(TreeError);
  });
});
