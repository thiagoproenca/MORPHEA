import { describe, expect, it } from "vitest";
import { TreeError } from "../src/tree/errors";
import { resolveTree } from "../src/tree/resolve";
import { TRASH_RETENTION_MS } from "../src/tree/tree";
import { makeTree, names } from "./helpers";

const DAY = 24 * 60 * 60 * 1000;

function sample() {
  const ctx = makeTree();
  const { tree } = ctx;
  const bd = tree.createStructure({ kind: "project", name: "Banco de Dados" });
  const provas = tree.createStructure({ kind: "folder", name: "Provas", parentId: bd.id });
  const p1 = tree.createDocument({ name: "Prova 1", docType: "page", parentId: provas.id });
  const p2 = tree.createDocument({ name: "Prova 2", docType: "page", parentId: provas.id });
  const ideias = tree.createDocument({ name: "Ideias", docType: "page" });
  return { ...ctx, bd, provas, p1, p2, ideias };
}

describe("Lixeira: excluir", () => {
  it("tira o item e o que está dentro dele da árvore visível, sem apagar", () => {
    const { tree, bd, provas, p1, p2 } = sample();
    const ids = tree.moveToTrash(provas.id);
    expect(ids.sort()).toEqual([provas.id, p1.id, p2.id].sort());
    expect(names(tree.children(bd.id))).toEqual([]);
    expect(tree.get(p1.id)?.name).toBe("Prova 1");
    expect(tree.isTrashed(p1.id)).toBe(true);
    expect(tree.isTrashed(bd.id)).toBe(false);
    expect(names(tree.trash())).toEqual(["Provas"]);
  });

  it("só marca o item excluído; o que está dentro não muda", () => {
    const { tree, store, provas, p1 } = sample();
    tree.moveToTrash(provas.id);
    expect(store.get(provas.id)?.trashedAt).toBe(1000);
    expect(store.get(p1.id)?.trashedAt).toBeUndefined();
    expect(store.get(p1.id)?.parentId).toBe(provas.id);
  });

  it("lista a lixeira do mais recente ao mais antigo", () => {
    const { tree, tick, p1, ideias } = sample();
    tree.moveToTrash(p1.id);
    tick();
    tree.moveToTrash(ideias.id);
    expect(names(tree.trash())).toEqual(["Ideias", "Prova 1"]);
  });

  it("não exclui duas vezes, não move, nem cria dentro do que está na lixeira", () => {
    const { tree, provas, p1, ideias } = sample();
    tree.moveToTrash(provas.id);
    expect(() => tree.moveToTrash(p1.id)).toThrow(TreeError);
    expect(() => tree.move(p1.id, null)).toThrow(TreeError);
    expect(() => tree.move(ideias.id, provas.id)).toThrow(TreeError);
    expect(() => tree.createDocument({ name: "X", docType: "page", parentId: provas.id })).toThrow(TreeError);
  });

  it("uma Nota associada excluída libera o lugar para outra", () => {
    const { tree, bd } = sample();
    const note = tree.attachNote(bd.id, { docType: "page" });
    tree.moveToTrash(note.id);
    expect(tree.noteOf(bd.id)).toBeUndefined();
    expect(tree.attachNote(bd.id, { docType: "page", name: "Nova" }).name).toBe("Nova");
  });
});

describe("Lixeira: restaurar", () => {
  it("devolve o item ao lugar de antes", () => {
    const { tree, bd, provas } = sample();
    tree.moveToTrash(provas.id);
    tree.restore(provas.id);
    expect(names(tree.children(bd.id))).toEqual(["Provas"]);
    expect(names(tree.children(provas.id))).toEqual(["Prova 1", "Prova 2"]);
    expect(tree.trash()).toEqual([]);
  });

  it("restaura junto a pasta, se ela também foi excluída", () => {
    const { tree, tick, bd, provas, p1 } = sample();
    tree.moveToTrash(p1.id);
    tick();
    tree.moveToTrash(provas.id);
    const restored = tree.restore(p1.id);
    expect(names(restored)).toEqual(["Provas", "Prova 1"]);
    expect(names(tree.children(bd.id))).toEqual(["Provas"]);
    expect(names(tree.children(provas.id))).toEqual(["Prova 1", "Prova 2"]);
    expect(tree.trash()).toEqual([]);
  });

  it("só restaura um item excluído", () => {
    const { tree, provas, p1 } = sample();
    tree.moveToTrash(provas.id);
    expect(() => tree.restore(p1.id)).toThrow(TreeError);
  });

  it("Nota associada cujo lugar foi ocupado volta como documento comum", () => {
    const { tree, tick, bd, provas } = sample();
    const old = tree.attachNote(bd.id, { docType: "page", name: "Antiga" });
    tree.moveToTrash(old.id);
    tick();
    tree.attachNote(bd.id, { docType: "page", name: "Nova" });
    tree.restore(old.id);
    expect(tree.noteOf(bd.id)?.name).toBe("Nova");
    expect(names(tree.children(bd.id))).toEqual([provas.name, "Antiga"]);
    expect(tree.get(old.id)?.role).toBeUndefined();
  });

  it("Nota associada com o lugar livre volta como nota", () => {
    const { tree, bd } = sample();
    const note = tree.attachNote(bd.id, { docType: "page" });
    tree.moveToTrash(note.id);
    tree.restore(note.id);
    expect(tree.noteOf(bd.id)?.id).toBe(note.id);
  });
});

describe("Lixeira: apagar de vez", () => {
  it("apaga o item e tudo dentro dele, inclusive o que foi excluído antes", () => {
    const { tree, store, tick, provas, p1, p2 } = sample();
    tree.moveToTrash(p1.id);
    tick();
    tree.moveToTrash(provas.id);
    const removed = tree.purge(provas.id);
    expect(removed.sort()).toEqual([provas.id, p1.id, p2.id].sort());
    expect(store.get(p1.id)).toBeUndefined();
    expect(tree.trash()).toEqual([]);
    // Nada fica órfão nem reaparece na raiz.
    expect(tree.pendingRepairs()).toEqual([]);
  });

  it("não apaga de vez o que não está na lixeira", () => {
    const { tree, ideias } = sample();
    expect(() => tree.purge(ideias.id)).toThrow(TreeError);
  });

  it("esvaziar a lixeira apaga tudo o que está nela", () => {
    const { tree, p1, ideias } = sample();
    tree.moveToTrash(p1.id);
    tree.moveToTrash(ideias.id);
    expect(tree.emptyTrash().sort()).toEqual([p1.id, ideias.id].sort());
    expect(tree.trash()).toEqual([]);
  });

  it("apaga sozinho o que está na lixeira há 30 dias", () => {
    const { tree, advance, p1, ideias } = sample();
    tree.moveToTrash(p1.id);
    advance(10 * DAY);
    tree.moveToTrash(ideias.id);
    advance(20 * DAY - 1);
    expect(tree.purgeExpired()).toEqual([]);
    advance(1);
    expect(tree.purgeExpired()).toEqual([p1.id]);
    expect(names(tree.trash())).toEqual(["Ideias"]);
    expect(TRASH_RETENTION_MS).toBe(30 * DAY);
  });
});

describe("Lixeira: leitura da árvore", () => {
  it("uma Nota excluída não disputa o lugar de Nota associada", () => {
    const base = { kind: "document" as const, docType: "page", order: "a0", updatedAt: 1, movedAt: 1 };
    const resolved = resolveTree([
      { id: "f", kind: "folder", name: "F", parentId: null, order: "a0", createdAt: 1, updatedAt: 1, movedAt: 1 },
      { ...base, id: "velha", name: "Velha", parentId: "f", role: "note", createdAt: 1, trashedAt: 5 },
      { ...base, id: "nova", name: "Nova", parentId: "f", role: "note", createdAt: 2 },
    ]);
    expect(resolved.noteOf.get("f")).toBe("nova");
    expect(resolved.repairs).toEqual([]);
    expect(resolved.trashed.has("velha")).toBe(true);
  });
});

describe("Lixeira: de onde vem o item", () => {
  it("acha o item excluído que deixa um documento na lixeira", () => {
    const { tree, provas, p1, ideias } = sample();
    expect(tree.trashRootOf(p1.id)).toBeUndefined();
    tree.moveToTrash(provas.id);
    expect(tree.trashRootOf(p1.id)?.id).toBe(provas.id);
    expect(tree.trashRootOf(provas.id)?.id).toBe(provas.id);
    expect(tree.trashRootOf(ideias.id)).toBeUndefined();
  });
});
