import { MemorySpaceStore } from "@morphea/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { documentPath, openSpace } from "../src/space";

const DAY = 24 * 60 * 60 * 1000;
const settle = () => vi.advanceTimersByTimeAsync(0);

function options(list: string[], clock: { now: number }) {
  return { tree: { newId: () => list.shift() ?? "sobrou", now: () => clock.now } };
}

async function withDocument(store: MemorySpaceStore, clock: { now: number }) {
  const space = await openSpace(store, { create: true, ...options(["S", "f1", "d1", "d2"], clock) });
  space.tree.createStructure({ kind: "folder", name: "Provas" });
  space.tree.createDocument({ name: "Prova 1", docType: "page", parentId: "f1" });
  space.tree.createDocument({ name: "Ideias", docType: "page" });
  for (const id of ["d1", "d2"]) {
    const handle = await space.openDocument(id);
    handle.doc.getText("t").insert(0, `texto de ${id}`);
    await handle.release();
  }
  return space;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Lixeira no Space", () => {
  it("guarda a marca de lixeira e reabre com o item excluído", async () => {
    const store = new MemorySpaceStore();
    const clock = { now: 1000 };
    const space = await withDocument(store, clock);
    space.tree.moveToTrash("f1");
    await space.close();
    const reopened = await openSpace(store, { tree: { now: () => clock.now } });
    expect(reopened.tree.trash().map((n) => n.name)).toEqual(["Provas"]);
    expect(reopened.tree.isTrashed("d1")).toBe(true);
    // O conteúdo de quem está na lixeira continua no disco.
    expect(await store.read(documentPath("d1"))).not.toBeNull();
    reopened.tree.restore("f1");
    expect(reopened.tree.children().map((n) => n.name)).toEqual(["Provas", "Ideias"]);
  });

  it("apagar de vez tira da pasta o arquivo do conteúdo", async () => {
    const store = new MemorySpaceStore();
    const clock = { now: 1000 };
    const space = await withDocument(store, clock);
    space.tree.moveToTrash("f1");
    space.tree.purge("f1");
    await settle();
    expect(await store.read(documentPath("d1"))).toBeNull();
    expect(await store.read(documentPath("d2"))).not.toBeNull();
    await space.close();
  });

  it("um documento aberto e apagado de vez some da pasta quando a aba fecha", async () => {
    const store = new MemorySpaceStore();
    const clock = { now: 1000 };
    const space = await withDocument(store, clock);
    const handle = await space.openDocument("d2");
    handle.doc.getText("t").insert(0, "mais ");
    space.tree.moveToTrash("d2");
    space.tree.purge("d2");
    await settle();
    await handle.release();
    await settle();
    await space.close();
    expect(await store.read(documentPath("d2"))).toBeNull();
  });

  it("ao abrir, apaga de vez o que está na lixeira há 30 dias", async () => {
    const store = new MemorySpaceStore();
    const clock = { now: 1000 };
    const space = await withDocument(store, clock);
    space.tree.moveToTrash("d1");
    await space.close();
    clock.now += 30 * DAY;
    const reopened = await openSpace(store, { tree: { now: () => clock.now } });
    expect(reopened.tree.get("d1")).toBeUndefined();
    expect(await store.read(documentPath("d1"))).toBeNull();
    expect(reopened.tree.get("d2")).toBeDefined();
  });

  it("ao abrir, apaga arquivos de documentos que não existem mais", async () => {
    const store = new MemorySpaceStore();
    const clock = { now: 1000 };
    const space = await withDocument(store, clock);
    await space.close();
    const orphan = new Y.Doc();
    orphan.getText("t").insert(0, "sobra");
    await store.write(documentPath("sumiu"), Y.encodeStateAsUpdate(orphan));
    await openSpace(store);
    expect(await store.read(documentPath("sumiu"))).toBeNull();
    expect(await store.read(documentPath("d1"))).not.toBeNull();
  });

  it("trashRetentionMs null não apaga nada ao abrir", async () => {
    const store = new MemorySpaceStore();
    const clock = { now: 1000 };
    const space = await withDocument(store, clock);
    space.tree.moveToTrash("d1");
    await space.close();
    clock.now += 90 * DAY;
    const reopened = await openSpace(store, { trashRetentionMs: null, tree: { now: () => clock.now } });
    expect(reopened.tree.isTrashed("d1")).toBe(true);
  });
});
