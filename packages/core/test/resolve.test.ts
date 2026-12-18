import { describe, expect, it } from "vitest";
import { resolveTree } from "../src/tree/resolve";
import type { TreeNode } from "../src/tree/types";
import { makeTree, names } from "./helpers";

function node(id: string, parentId: string | null, extra: Partial<TreeNode> = {}): TreeNode {
  return {
    id,
    kind: "folder",
    name: id,
    parentId,
    order: "V",
    createdAt: 0,
    updatedAt: 0,
    movedAt: 0,
    ...extra,
  };
}

describe("resolveTree: estados vindos de sincronização", () => {
  it("leva para a raiz um item cujo pai foi apagado em outro computador", () => {
    const tree = resolveTree([node("a", "sumiu")]);
    expect(tree.parentOf.get("a")).toBeNull();
    expect(tree.repairs).toEqual([{ id: "a", reason: "orphan", parentId: null }]);
  });

  it("desfaz um ciclo de dois movendo para a raiz o item movido por último", () => {
    // Computador 1 moveu A para dentro de B; computador 2 moveu B para dentro de A.
    const tree = resolveTree([node("a", "b", { movedAt: 10 }), node("b", "a", { movedAt: 20 })]);
    expect(tree.parentOf.get("b")).toBeNull();
    expect(tree.parentOf.get("a")).toBe("b");
    expect(tree.repairs).toEqual([{ id: "b", reason: "cycle", parentId: null }]);
  });

  it("desfaz um ciclo de três e preserva o resto da árvore", () => {
    const tree = resolveTree([
      node("a", "c", { movedAt: 5 }),
      node("b", "a", { movedAt: 30 }),
      node("c", "b", { movedAt: 7 }),
      node("d", "a"),
    ]);
    expect(tree.parentOf.get("b")).toBeNull();
    expect(tree.parentOf.get("d")).toBe("a");
    expect(tree.repairs.filter((r) => r.reason === "cycle")).toHaveLength(1);
  });

  it("chega ao mesmo resultado em qualquer ordem de leitura", () => {
    const nodes = [node("a", "b", { movedAt: 10 }), node("b", "c", { movedAt: 10 }), node("c", "a", { movedAt: 10 })];
    const first = resolveTree(nodes);
    const second = resolveTree([...nodes].reverse());
    expect([...first.parentOf.entries()].sort()).toEqual([...second.parentOf.entries()].sort());
  });

  it("mantém só a primeira Nota associada quando duas foram criadas ao mesmo tempo", () => {
    const tree = resolveTree([
      node("p", null),
      node("n1", "p", { kind: "document", role: "note", createdAt: 5 }),
      node("n2", "p", { kind: "document", role: "note", createdAt: 9 }),
    ]);
    expect(tree.noteOf.get("p")).toBe("n1");
    expect(tree.childrenOf.get("p")?.map((n) => n.id)).toEqual(["n2"]);
    expect(tree.repairs).toEqual([{ id: "n2", reason: "duplicate-note", clearRole: true }]);
  });
});

describe("SpaceTree.repair", () => {
  it("grava os reparos e depois não há mais nada a reparar", () => {
    const { tree, store } = makeTree();
    const a = tree.createStructure({ kind: "folder", name: "A" });
    const b = tree.createStructure({ kind: "folder", name: "B" });
    // Simula a chegada de mudanças conflitantes de dois computadores.
    store.set({ ...(store.get(a.id) as TreeNode), parentId: b.id, movedAt: 50 });
    store.set({ ...(store.get(b.id) as TreeNode), parentId: a.id, movedAt: 60 });

    expect(tree.pendingRepairs()).toHaveLength(1);
    expect(names(tree.children())).toEqual(["B"]);
    tree.repair();
    expect(tree.pendingRepairs()).toHaveLength(0);
    expect(store.get(b.id)?.parentId).toBeNull();
  });
});
