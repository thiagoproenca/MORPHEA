import { SpaceTree, type TreeNode } from "@morphea/core";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { NODES_KEY, YTreeStore } from "../src/tree-store";

/** Um "computador": um Y.Doc com sua árvore. */
function machine(clientID: number, ids: string[]) {
  const doc = new Y.Doc();
  doc.clientID = clientID;
  let time = 1000 * clientID;
  const tree = new SpaceTree(new YTreeStore(doc), {
    now: () => (time += 10),
    newId: () => ids.shift() ?? `x${time}`,
  });
  return { doc, tree };
}

/** Troca as atualizações entre os dois lados, como a sincronização faria. */
function sync(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
}

const names = (nodes: readonly TreeNode[]) => nodes.map((n) => n.name);

describe("YTreeStore", () => {
  it("serve de armazenamento para o SpaceTree", () => {
    const { tree } = machine(1, ["p1", "f1", "d1", "n1"]);
    const p = tree.createStructure({ kind: "project", name: "Banco de Dados" });
    const f = tree.createStructure({ kind: "folder", name: "Provas", parentId: p.id });
    tree.createDocument({ name: "P1", docType: "note", parentId: f.id });
    tree.attachNote(p.id);
    tree.rename(f.id, "Avaliações");
    expect(names(tree.children(p.id))).toEqual(["Avaliações"]);
    expect(tree.noteOf(p.id)?.name).toBe("Banco de Dados");
    tree.detachNote(p.id);
    expect(tree.get("n1")?.role).toBeUndefined();
    expect(tree.remove(p.id).sort()).toEqual(["d1", "f1", "n1", "p1"]);
    expect(tree.children()).toEqual([]);
  });

  it("sobrevive à ida e volta em bytes", () => {
    const a = machine(1, ["p1", "d1"]);
    a.tree.createStructure({ kind: "project", name: "Faculdade" });
    a.tree.createDocument({ name: "Ideias", docType: "note", parentId: "p1" });
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(a.doc));
    const tree = new SpaceTree(new YTreeStore(doc));
    expect(tree.get("d1")).toEqual(a.tree.get("d1"));
    expect(names(tree.children("p1"))).toEqual(["Ideias"]);
  });

  it("invalida o cache da árvore quando chega mudança de fora", () => {
    const a = machine(1, ["p1"]);
    const b = machine(2, []);
    expect(b.tree.children()).toEqual([]);
    a.tree.createStructure({ kind: "folder", name: "Nova" });
    sync(a.doc, b.doc);
    expect(names(b.tree.children())).toEqual(["Nova"]);
  });

  it("renomear num computador e mover no outro: as duas mudanças sobrevivem", () => {
    const a = machine(1, ["f1", "f2", "f3"]);
    a.tree.createStructure({ kind: "folder", name: "Provas" });
    a.tree.createStructure({ kind: "folder", name: "Disciplina A" });
    a.tree.createStructure({ kind: "folder", name: "Disciplina B" });
    // clientID maior vence empates de campo no Yjs; testamos nas duas direções.
    for (const [renameOn, moveOn] of [[1, 2], [2, 1]] as const) {
      const one = machine(renameOn, []);
      const two = machine(moveOn, []);
      Y.applyUpdate(one.doc, Y.encodeStateAsUpdate(a.doc));
      Y.applyUpdate(two.doc, Y.encodeStateAsUpdate(a.doc));
      one.tree.rename("f1", "Avaliações");
      two.tree.move("f1", "f2");
      sync(one.doc, two.doc);
      for (const side of [one, two]) {
        expect(side.tree.get("f1")?.name).toBe("Avaliações");
        expect(side.tree.parentOf("f1")).toBe("f2");
      }
    }
  });

  it("mover A para dentro de B e B para dentro de A em paralelo não cria ciclo", () => {
    const a = machine(1, ["A", "B"]);
    a.tree.createStructure({ kind: "folder", name: "A" });
    a.tree.createStructure({ kind: "folder", name: "B" });
    const b = machine(2, []);
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));
    a.tree.move("A", "B");
    b.tree.move("B", "A");
    sync(a.doc, b.doc);
    expect(a.tree.parentOf("A")).toBe(b.tree.parentOf("A"));
    expect(a.tree.parentOf("B")).toBe(b.tree.parentOf("B"));
    expect([a.tree.parentOf("A"), a.tree.parentOf("B")]).toContain(null);
  });

  it("só grava os campos que mudaram", () => {
    const { doc, tree } = machine(1, ["f1"]);
    tree.createStructure({ kind: "folder", name: "Provas" });
    const touched = new Set<string>();
    doc.getMap<Y.Map<unknown>>(NODES_KEY).get("f1")?.observe((event) => {
      for (const key of event.keysChanged) touched.add(key);
    });
    tree.rename("f1", "Avaliações");
    expect([...touched].sort()).toEqual(["editedAt", "name", "updatedAt"]);
  });

  it("remove campos opcionais que deixaram de existir", () => {
    const { doc, tree } = machine(1, ["p1", "n1"]);
    tree.createStructure({ kind: "project", name: "P" });
    tree.attachNote("p1");
    const stored = doc.getMap<Y.Map<unknown>>(NODES_KEY).get("n1");
    expect(stored?.get("role")).toBe("note");
    tree.detachNote("p1");
    expect(stored?.has("role")).toBe(false);
    expect(tree.get("n1")).not.toHaveProperty("role");
  });

  it("ignora nós malformados sem perder os outros", () => {
    const doc = new Y.Doc();
    const nodes = doc.getMap<Y.Map<unknown>>(NODES_KEY);
    const bad = new Y.Map<unknown>();
    bad.set("kind", "planeta");
    nodes.set("ruim", bad);
    const store = new YTreeStore(doc);
    const tree = new SpaceTree(store, { newId: () => "ok" });
    tree.createStructure({ kind: "folder", name: "Boa" });
    expect([...store.values()].map((n) => n.id)).toEqual(["ok"]);
    expect(store.get("ruim")).toBeUndefined();
    expect(nodes.has("ruim")).toBe(true);
  });
});

describe("propriedades no Yjs", () => {
  it("guarda propriedades e tipos, e relê depois de gravar", () => {
    const doc = new Y.Doc();
    const store = new YTreeStore(doc);
    const tree = new SpaceTree(store, { newId: () => "a" });
    const a = tree.createDocument({ name: "A", docType: "page" });
    tree.setProperty(a.id, "prazo", "2026-11-06");
    tree.setProperty(a.id, "tags", ["sql"], "tags");
    tree.setProperty(a.id, "fonte", { target: "x", name: "Livro" });
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
    const reread = new YTreeStore(copy);
    expect(reread.get(a.id)?.properties).toEqual({ prazo: "2026-11-06", tags: ["sql"], fonte: { target: "x", name: "Livro" } });
    expect(Object.fromEntries(reread.propertyTypes())).toEqual({ prazo: "date", tags: "tags", fonte: "link" });
  });

  it("propriedades diferentes editadas em dois computadores sobrevivem as duas", () => {
    const one = new Y.Doc();
    const treeOne = new SpaceTree(new YTreeStore(one), { newId: () => "a" });
    const a = treeOne.createDocument({ name: "A", docType: "page" });
    treeOne.setProperty(a.id, "status", "rascunho");
    const two = new Y.Doc();
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
    const treeTwo = new SpaceTree(new YTreeStore(two));
    treeOne.setProperty(a.id, "status", "pronto");
    treeTwo.setProperty(a.id, "prazo", "2026-11-06");
    Y.applyUpdate(one, Y.encodeStateAsUpdate(two));
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
    expect(treeOne.get(a.id)?.properties).toEqual({ status: "pronto", prazo: "2026-11-06" });
    expect(treeTwo.get(a.id)?.properties).toEqual(treeOne.get(a.id)?.properties);
  });

  it("gravar o mesmo valor de novo não gera mudança", () => {
    const doc = new Y.Doc();
    const tree = new SpaceTree(new YTreeStore(doc), { newId: () => "a" });
    const a = tree.createDocument({ name: "A", docType: "page" });
    tree.setProperty(a.id, "tags", ["sql"], "tags");
    let updates = 0;
    doc.on("update", () => updates++);
    tree.setProperty(a.id, "tags", ["sql"]);
    tree.rename(a.id, "A2");
    expect(updates).toBe(1);
  });
});
