import { MemoryTreeStore, SpaceTree } from "@morphea/core";
import { describe, expect, it } from "vitest";
import { daysLeft, originPath, trashedAgo } from "../src/trash/Trash";

const DAY = 24 * 60 * 60 * 1000;

describe("Lixeira: textos", () => {
  it("diz há quanto tempo o item foi excluído", () => {
    const now = 100 * DAY;
    expect(trashedAgo(now - 1000, now)).toBe("hoje");
    expect(trashedAgo(now - DAY, now)).toBe("ontem");
    expect(trashedAgo(now - 3 * DAY, now)).toBe("há 3 dias");
  });

  it("conta os dias até apagar de vez", () => {
    const now = 100 * DAY;
    expect(daysLeft(now, now)).toBe(30);
    expect(daysLeft(now - 29.5 * DAY, now)).toBe(1);
    expect(daysLeft(now - 40 * DAY, now)).toBe(0);
  });

  it("mostra de onde o item saiu", () => {
    let n = 0;
    const tree = new SpaceTree(new MemoryTreeStore(), { newId: () => `n${++n}` });
    const bd = tree.createStructure({ kind: "project", name: "Banco de Dados" });
    const provas = tree.createStructure({ kind: "folder", name: "Provas", parentId: bd.id });
    const p1 = tree.createDocument({ name: "Prova 1", docType: "page", parentId: provas.id });
    tree.moveToTrash(p1.id);
    const resolved = tree.resolved();
    expect(originPath(resolved, resolved.nodes.get(p1.id)!)).toBe("Banco de Dados › Provas");
    expect(originPath(resolved, resolved.nodes.get(bd.id)!)).toBe("");
  });
});
