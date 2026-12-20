import { MemorySpaceStore, type SaveState } from "@morphea/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { documentPath, FORMAT_VERSION, openSpace, SPACE_FILE, SpaceError } from "../src/space";
import { ControlledStore } from "./helpers";

function ids(...list: string[]) {
  return { tree: { newId: () => list.shift() ?? "sobrou" } };
}

/** Deixa as promessas pendentes andarem, sem avançar o relógio. */
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("openSpace: abrir e criar", () => {
  it("recusa pasta sem space.yjs, a menos que peça para criar", async () => {
    const store = new MemorySpaceStore();
    await expect(openSpace(store)).rejects.toMatchObject({ code: "not-found" });
    expect(await store.list()).toEqual([]);
  });

  it("cria o Space já gravado, com ID e versão do formato", async () => {
    const store = new MemorySpaceStore();
    const space = await openSpace(store, { create: true, ...ids("SPACE1") });
    expect(space.id).toBe("SPACE1");
    expect(space.saveState).toBe("saved");
    expect(await store.list()).toEqual([SPACE_FILE]);
    const reopened = await openSpace(store);
    expect(reopened.id).toBe("SPACE1");
  });

  it("guarda nome e cor do Space", async () => {
    const store = new MemorySpaceStore();
    const space = await openSpace(store, { create: true });
    expect(space.name).toBeNull();
    space.setIdentity({ name: "  Faculdade ", color: "#2f9e6b" });
    expect(() => space.setIdentity({ color: "verde" })).toThrow(SpaceError);
    await space.close();
    const reopened = await openSpace(store);
    expect([reopened.name, reopened.color]).toEqual(["Faculdade", "#2f9e6b"]);
    reopened.setIdentity({ color: null });
    expect(reopened.color).toBeNull();
  });

  it("reabre a árvore como ficou", async () => {
    const store = new MemorySpaceStore();
    const space = await openSpace(store, { create: true, ...ids("S", "p1", "d1") });
    space.tree.createStructure({ kind: "project", name: "Faculdade" });
    space.tree.createDocument({ name: "Ideias", docType: "note", parentId: "p1" });
    await space.close();
    const reopened = await openSpace(store);
    expect(reopened.tree.children("p1").map((n) => n.name)).toEqual(["Ideias"]);
  });

  it("não sobrescreve um space.yjs corrompido", async () => {
    const store = new MemorySpaceStore();
    const garbage = new Uint8Array([255, 1, 2, 3, 4, 5]);
    await store.write(SPACE_FILE, garbage);
    await expect(openSpace(store, { create: true })).rejects.toMatchObject({ code: "corrupt" });
    expect(await store.read(SPACE_FILE)).toEqual(garbage);
  });

  it("recusa um space.yjs truncado", async () => {
    const store = new MemorySpaceStore();
    const space = await openSpace(store, { create: true });
    for (let i = 0; i < 20; i++) space.tree.createStructure({ kind: "folder", name: `Pasta ${i}` });
    await space.close();
    const full = (await store.read(SPACE_FILE)) as Uint8Array;
    await store.write(SPACE_FILE, full.slice(0, Math.floor(full.length / 2)));
    await expect(openSpace(store)).rejects.toBeInstanceOf(SpaceError);
  });

  it("recusa space.yjs sem identificação do Space", async () => {
    const store = new MemorySpaceStore();
    await store.write(SPACE_FILE, Y.encodeStateAsUpdate(new Y.Doc()));
    await expect(openSpace(store)).rejects.toMatchObject({ code: "corrupt" });
  });

  it("recusa abrir um formato mais novo que o suportado", async () => {
    const store = new MemorySpaceStore();
    const doc = new Y.Doc();
    doc.getMap("meta").set("formatVersion", FORMAT_VERSION + 1);
    doc.getMap("meta").set("spaceId", "S");
    await store.write(SPACE_FILE, Y.encodeStateAsUpdate(doc));
    await expect(openSpace(store)).rejects.toMatchObject({ code: "unsupported-format" });
  });
});

describe("Salvamento automático", () => {
  it("salva 500 ms depois da última edição", async () => {
    const store = new ControlledStore();
    const space = await openSpace(store, { create: true });
    store.writes.length = 0;
    space.tree.createStructure({ kind: "folder", name: "A" });
    expect(space.saveState).toBe("pending");
    await vi.advanceTimersByTimeAsync(300);
    space.tree.createStructure({ kind: "folder", name: "B" });
    await vi.advanceTimersByTimeAsync(300);
    expect(store.writes).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(store.writes).toEqual([SPACE_FILE]);
    expect(space.saveState).toBe("saved");
  });

  it("quem edita sem parar ainda salva a cada 5 s no máximo", async () => {
    const store = new ControlledStore();
    const space = await openSpace(store, { create: true });
    store.writes.length = 0;
    for (let i = 0; i < 24; i++) {
      space.tree.createStructure({ kind: "folder", name: `P${i}` });
      await vi.advanceTimersByTimeAsync(250);
    }
    // 6 s de edição contínua, uma a cada 250 ms: pelo menos uma gravação.
    expect(store.writes.length).toBeGreaterThanOrEqual(1);
  });

  it("só mostra Salvo depois que a gravação termina", async () => {
    const store = new ControlledStore();
    const space = await openSpace(store, { create: true });
    const states: SaveState[] = [];
    space.onSaveState(({ state }) => states.push(state));
    store.hold = true;
    space.tree.createStructure({ kind: "folder", name: "A" });
    await vi.advanceTimersByTimeAsync(500);
    expect(space.saveState).toBe("saving");
    store.release();
    await settle();
    expect(space.saveState).toBe("saved");
    expect(states).toEqual(["pending", "saving", "saved"]);
  });

  it("edição durante a gravação entra na rodada seguinte", async () => {
    const store = new ControlledStore();
    const space = await openSpace(store, { create: true });
    store.writes.length = 0;
    store.hold = true;
    space.tree.createStructure({ kind: "folder", name: "A" });
    await vi.advanceTimersByTimeAsync(500);
    space.tree.createStructure({ kind: "folder", name: "B" });
    store.release();
    await settle();
    expect(space.saveState).toBe("pending");
    store.hold = false;
    await vi.advanceTimersByTimeAsync(500);
    expect(space.saveState).toBe("saved");
    const reopened = await openSpace(store);
    expect(reopened.tree.children().map((n) => n.name)).toEqual(["A", "B"]);
  });

  it("falha de gravação vira erro, tenta de novo e se recupera", async () => {
    const store = new ControlledStore();
    const space = await openSpace(store, { create: true });
    store.failWith = new Error("disco cheio");
    space.tree.createStructure({ kind: "folder", name: "A" });
    await vi.advanceTimersByTimeAsync(500);
    expect(space.saveState).toBe("error");
    expect(space.saveError).toEqual(new Error("disco cheio"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(space.saveState).toBe("error");
    store.failWith = null;
    await vi.advanceTimersByTimeAsync(2000);
    expect(space.saveState).toBe("saved");
    expect((await openSpace(store)).tree.children().map((n) => n.name)).toEqual(["A"]);
  });

  it("flush grava na hora e rejeita se falhar", async () => {
    const store = new ControlledStore();
    const space = await openSpace(store, { create: true });
    space.tree.createStructure({ kind: "folder", name: "A" });
    await space.flush();
    expect(space.saveState).toBe("saved");
    store.failWith = new Error("sem permissão");
    space.tree.createStructure({ kind: "folder", name: "B" });
    await expect(space.flush()).rejects.toThrow("sem permissão");
    expect(space.saveState).toBe("error");
  });
});

describe("Documentos (docs/<id>.yjs)", () => {
  it("guarda o conteúdo de cada documento no seu arquivo", async () => {
    const store = new MemorySpaceStore();
    const space = await openSpace(store, { create: true, ...ids("S", "d1") });
    space.tree.createDocument({ name: "Ideias", docType: "note" });
    const handle = await space.openDocument("d1");
    handle.doc.getText("body").insert(0, "olá");
    await handle.release();
    expect(await store.list("docs/")).toEqual(["docs/d1.yjs"]);
    await space.close();
    const reopened = await openSpace(store);
    const again = await reopened.openDocument("d1");
    expect(again.doc.getText("body").toString()).toBe("olá");
  });

  it("documento novo sem edição não cria arquivo", async () => {
    const store = new MemorySpaceStore();
    const space = await openSpace(store, { create: true, ...ids("S", "d1") });
    space.tree.createDocument({ name: "Vazio", docType: "note" });
    const handle = await space.openDocument("d1");
    await handle.release();
    await space.close();
    expect(await store.list("docs/")).toEqual([]);
  });

  it("duas aberturas compartilham o mesmo Y.Doc até a última liberar", async () => {
    const space = await openSpace(new MemorySpaceStore(), { create: true, ...ids("S", "d1") });
    space.tree.createDocument({ name: "Ideias", docType: "note" });
    const [a, b] = await Promise.all([space.openDocument("d1"), space.openDocument("d1")]);
    expect(a.doc).toBe(b.doc);
    await a.release();
    expect(b.doc.isDestroyed).toBe(false);
    await b.release();
    expect(b.doc.isDestroyed).toBe(true);
    const c = await space.openDocument("d1");
    expect(c.doc).not.toBe(a.doc);
  });

  it("edição de documento passa pelo mesmo estado de salvamento", async () => {
    const store = new ControlledStore();
    const space = await openSpace(store, { create: true, ...ids("S", "d1") });
    space.tree.createDocument({ name: "Ideias", docType: "note" });
    await space.flush();
    const handle = await space.openDocument("d1");
    store.writes.length = 0;
    handle.doc.getText("body").insert(0, "x");
    expect(space.saveState).toBe("pending");
    await vi.advanceTimersByTimeAsync(500);
    // A árvore grava junto a hora da edição ("Editado em", ADR-038).
    expect([...store.writes].sort()).toEqual(["docs/d1.yjs", "space.yjs"]);
    expect(space.saveState).toBe("saved");
  });

  it("só abre documentos que existem na árvore deste Space", async () => {
    const space = await openSpace(new MemorySpaceStore(), { create: true, ...ids("S", "p1") });
    space.tree.createStructure({ kind: "project", name: "P" });
    await expect(space.openDocument("p1")).rejects.toMatchObject({ code: "invalid-document" });
    await expect(space.openDocument("nao-existe")).rejects.toMatchObject({ code: "invalid-document" });
  });

  it("documento corrompido falha ao abrir e o arquivo fica intacto", async () => {
    const store = new MemorySpaceStore();
    const space = await openSpace(store, { create: true, ...ids("S", "d1") });
    space.tree.createDocument({ name: "Ideias", docType: "note" });
    const garbage = new Uint8Array([255, 9, 9, 9]);
    await store.write("docs/d1.yjs", garbage);
    await expect(space.openDocument("d1")).rejects.toMatchObject({ code: "corrupt" });
    await space.close();
    expect(await store.read("docs/d1.yjs")).toEqual(garbage);
  });

  it("documento incompleto (atualização sem o começo) é recusado, não aberto vazio", async () => {
    const store = new MemorySpaceStore();
    const space = await openSpace(store, { create: true, ...ids("S", "d1") });
    space.tree.createDocument({ name: "Ideias", docType: "note" });
    const source = new Y.Doc();
    source.getText("body").insert(0, "começo");
    const before = Y.encodeStateVector(source);
    source.getText("body").insert(6, " e fim");
    const onlyTheEnd = Y.encodeStateAsUpdate(source, before);
    await store.write("docs/d1.yjs", onlyTheEnd);
    await expect(space.openDocument("d1")).rejects.toMatchObject({ code: "corrupt" });
    expect(await store.read("docs/d1.yjs")).toEqual(onlyTheEnd);
  });

  it("IDs que escapariam da pasta docs/ são recusados", () => {
    expect(documentPath("01J9Z3K8Q4W5E6R7T8Y9U0I1O2")).toBe("docs/01J9Z3K8Q4W5E6R7T8Y9U0I1O2.yjs");
    for (const id of ["../space", "a/b", "", "a.b"]) {
      expect(() => documentPath(id), id).toThrow(SpaceError);
    }
  });

  it("depois de fechar, não abre mais documentos", async () => {
    const space = await openSpace(new MemorySpaceStore(), { create: true, ...ids("S", "d1") });
    space.tree.createDocument({ name: "Ideias", docType: "note" });
    await space.close();
    await expect(space.openDocument("d1")).rejects.toMatchObject({ code: "closed" });
  });
});
