import { MemorySpaceStore } from "@morphea/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openSpace, SPACE_FILE, type RecoveryJournal } from "../src/space";
import { ControlledStore } from "./helpers";

class MemoryJournal implements RecoveryJournal {
  readonly data = new Map<string, Uint8Array>();
  full = false;
  read = (key: string) => this.data.get(key)?.slice() ?? null;
  write = (key: string, value: Uint8Array) => {
    if (this.full) throw new DOMException("cheio", "QuotaExceededError");
    this.data.set(key, value.slice());
  };
  remove = (key: string) => void this.data.delete(key);
}

const ids = (...list: string[]) => ({ tree: { newId: () => list.shift() ?? "sobrou" } });

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("Diário de recuperação", () => {
  it("guarda o que não foi gravado e reaplica na próxima abertura", async () => {
    const store = new MemorySpaceStore();
    const journal = new MemoryJournal();
    const space = await openSpace(store, { create: true, journal, ...ids("S", "d1") });
    space.tree.createDocument({ name: "Ideia", docType: "text" });
    const handle = await space.openDocument("d1");
    handle.doc.getText("text").insert(0, "escrito antes de recarregar");
    // A página fecha agora: nada passou pelo salvamento automático.
    expect(space.writeJournal()).toBe(true);
    expect([...journal.data.keys()].sort()).toEqual(["S/docs/d1.yjs", "S/space.yjs"]);
    expect(await store.read("docs/d1.yjs")).toBeNull();

    const reopened = await openSpace(store, { journal });
    expect(reopened.tree.get("d1")?.name).toBe("Ideia");
    const again = await reopened.openDocument("d1");
    expect(again.doc.getText("text").toString()).toBe("escrito antes de recarregar");
    // Vai para o disco e sai do diário.
    await reopened.flush();
    expect(journal.data.size).toBe(0);
    expect(await store.read("docs/d1.yjs")).not.toBeNull();
  });

  it("reaplicar o diário sobre um arquivo que já tem o conteúdo não duplica nada", async () => {
    const store = new MemorySpaceStore();
    const journal = new MemoryJournal();
    const space = await openSpace(store, { create: true, journal, ...ids("S", "d1") });
    space.tree.createDocument({ name: "Ideia", docType: "text" });
    const handle = await space.openDocument("d1");
    handle.doc.getText("text").insert(0, "uma vez");
    space.writeJournal();
    await space.flush(); // gravou no disco, mas suponha que a remoção do diário não aconteceu
    journal.write("S/docs/d1.yjs", (await store.read("docs/d1.yjs")) as Uint8Array);
    const reopened = await openSpace(store, { journal });
    expect((await reopened.openDocument("d1")).doc.getText("text").toString()).toBe("uma vez");
  });

  it("gravação em andamento também vai para o diário", async () => {
    const store = new ControlledStore();
    const journal = new MemoryJournal();
    const space = await openSpace(store, { create: true, journal, ...ids("S", "p1") });
    store.hold = true;
    space.tree.createStructure({ kind: "folder", name: "Provas" });
    await vi.advanceTimersByTimeAsync(500);
    expect(space.saveState).toBe("saving");
    expect(space.writeJournal()).toBe(true);
    expect(journal.data.has(`S/${SPACE_FILE}`)).toBe(true);
  });

  it("sem diário, ou com o diário cheio, avisa que não conseguiu", async () => {
    const plain = await openSpace(new MemorySpaceStore(), { create: true });
    plain.tree.createStructure({ kind: "folder", name: "A" });
    expect(plain.writeJournal()).toBe(false);
    const journal = new MemoryJournal();
    const space = await openSpace(new MemorySpaceStore(), { create: true, journal });
    expect(space.writeJournal()).toBe(true); // nada pendente
    space.tree.createStructure({ kind: "folder", name: "B" });
    journal.full = true;
    expect(space.writeJournal()).toBe(false);
  });

  it("cópia ilegível no diário é descartada e o arquivo do disco vale", async () => {
    const store = new MemorySpaceStore();
    const journal = new MemoryJournal();
    const space = await openSpace(store, { create: true, journal, ...ids("S") });
    space.tree.createStructure({ kind: "folder", name: "Provas" });
    await space.flush();
    journal.write(`S/${SPACE_FILE}`, new Uint8Array([255, 1, 2]));
    const reopened = await openSpace(store, { journal });
    expect(reopened.tree.children().map((n) => n.name)).toEqual(["Provas"]);
    expect(journal.data.size).toBe(0);
  });
});

describe("Arquivo de 0 byte", () => {
  it("documento vazio (página fechou entre criar e escrever) abre como novo, sem erro", async () => {
    const store = new MemorySpaceStore();
    const space = await openSpace(store, { create: true, ...ids("S", "d1") });
    space.tree.createDocument({ name: "Ideia", docType: "text" });
    await store.write("docs/d1.yjs", new Uint8Array(0));
    const handle = await space.openDocument("d1");
    handle.doc.getText("text").insert(0, "recomeço");
    await handle.release();
    const reopened = await openSpace(store);
    expect((await reopened.openDocument("d1")).doc.getText("text").toString()).toBe("recomeço");
  });

  it("space.yjs de 0 byte vale como pasta que ainda não é Space", async () => {
    const store = new MemorySpaceStore();
    await store.write(SPACE_FILE, new Uint8Array(0));
    await expect(openSpace(store)).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("peekDocument: o documento como está gravado, para o índice", () => {
  it("dá o hash dos bytes e lê sem abrir; muda o hash quando o conteúdo muda", async () => {
    const store = new MemorySpaceStore();
    const space = await openSpace(store, { create: true, ...ids("S", "d1") });
    space.tree.createDocument({ name: "Ideia", docType: "text" });
    const empty = await space.peekDocument("d1");
    expect(empty?.hash).toMatch(/^[0-9a-f]{64}$/);

    const handle = await space.openDocument("d1");
    handle.doc.getText("text").insert(0, "conteúdo");
    // Aberto: o arquivo pode estar atrás do que está na tela.
    expect(await space.peekDocument("d1")).toBeNull();
    await handle.release();

    const stored = await space.peekDocument("d1");
    expect(stored?.hash).not.toBe(empty?.hash);
    const doc = stored?.load();
    expect(doc?.getText("text").toString()).toBe("conteúdo");
    doc?.destroy();
    // Ler pelo peek não deixa o documento aberto.
    expect(await space.peekDocument("d1")).not.toBeNull();
    expect(await space.peekDocument("nao-existe")).toBeNull();
  });

  it("com cópia no diário de recuperação, o arquivo não vale: null", async () => {
    const store = new MemorySpaceStore();
    const journal = new MemoryJournal();
    const space = await openSpace(store, { create: true, journal, ...ids("S", "d1") });
    space.tree.createDocument({ name: "Ideia", docType: "text" });
    const handle = await space.openDocument("d1");
    handle.doc.getText("text").insert(0, "só no diário");
    space.writeJournal();
    const reopened = await openSpace(store, { journal });
    expect(await reopened.peekDocument("d1")).toBeNull();
  });
});
