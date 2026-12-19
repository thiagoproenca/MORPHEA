import { MemoryTreeStore } from "../src/tree/store";
import { SpaceTree } from "../src/tree/tree";
import type { TreeNode } from "../src/tree/types";

/** Árvore com relógio e IDs previsíveis, para testes legíveis. */
export function makeTree(): {
  tree: SpaceTree;
  store: MemoryTreeStore;
  tick: () => void;
  advance: (ms: number) => void;
} {
  const store = new MemoryTreeStore();
  let time = 1000;
  let counter = 0;
  const tree = new SpaceTree(store, {
    now: () => time,
    newId: () => `n${String(++counter).padStart(3, "0")}`,
  });
  return { tree, store, tick: () => void (time += 10), advance: (ms) => void (time += ms) };
}

export function names(nodes: readonly TreeNode[]): string[] {
  return nodes.map((n) => n.name);
}
