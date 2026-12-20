import { MemorySpaceStore } from "@morphea/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EDIT_MARK_INTERVAL, openSpace } from "../src/space";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Editado em (ADR-038)", () => {
  it("editar o conteúdo grava a hora; uma rajada grava a primeira e, ao fim do intervalo, a última", async () => {
    const store = new MemorySpaceStore();
    const space = await openSpace(store, { create: true });
    const node = space.tree.createDocument({ name: "Aula", docType: "text" });
    const created = space.tree.get(node.id)?.editedAt;
    expect(created).toBeUndefined();

    const handle = await space.openDocument(node.id);
    handle.doc.getText("text").insert(0, "a");
    expect(space.tree.get(node.id)?.editedAt).toBe(1_000_000);

    vi.setSystemTime(1_005_000);
    handle.doc.getText("text").insert(1, "b");
    vi.setSystemTime(1_010_000);
    handle.doc.getText("text").insert(2, "c");
    expect(space.tree.get(node.id)?.editedAt).toBe(1_000_000);
    await vi.advanceTimersByTimeAsync(EDIT_MARK_INTERVAL);
    expect(space.tree.get(node.id)?.editedAt).toBe(1_010_000);
    await handle.release();
    await space.close();
  });

  it("fechar o Space grava a última edição que ainda esperava", async () => {
    const store = new MemorySpaceStore();
    const space = await openSpace(store, { create: true });
    const node = space.tree.createDocument({ name: "Aula", docType: "text" });
    const handle = await space.openDocument(node.id);
    handle.doc.getText("text").insert(0, "a");
    vi.setSystemTime(1_002_000);
    handle.doc.getText("text").insert(1, "b");
    await handle.release();
    await space.close();
    const reopened = await openSpace(store);
    expect(reopened.tree.get(node.id)?.editedAt).toBe(1_002_000);
    await reopened.close();
  });

  it("abrir sem mudar nada não conta como edição; ícone e nome contam", async () => {
    const store = new MemorySpaceStore();
    const space = await openSpace(store, { create: true });
    const node = space.tree.createDocument({ name: "Aula", docType: "text" });
    const handle = await space.openDocument(node.id);
    await handle.release();
    expect(space.tree.get(node.id)?.editedAt).toBeUndefined();
    vi.setSystemTime(1_050_000);
    space.tree.setIcon(node.id, "emoji:🎓");
    expect(space.tree.get(node.id)).toMatchObject({ icon: "emoji:🎓", editedAt: 1_050_000 });
    await space.close();
    const reopened = await openSpace(store);
    expect(reopened.tree.get(node.id)?.icon).toBe("emoji:🎓");
    reopened.tree.setIcon(node.id, null);
    expect(reopened.tree.get(node.id)?.icon).toBeUndefined();
    expect(() => reopened.tree.setIcon(node.id, "lucide:Não Vale")).toThrow("Ícone inválido");
    await reopened.close();
  });
});
