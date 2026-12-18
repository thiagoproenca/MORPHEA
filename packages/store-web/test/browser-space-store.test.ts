import { describeSpaceStore } from "@morphea/core/testing";
import { describe, expect, it } from "vitest";
import { BrowserSpaceStore } from "../src/browser-space-store";

let counter = 0;

/** Pasta nova e vazia no armazenamento privado do navegador para cada teste. */
async function emptyFolder(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(`teste-${Date.now()}-${++counter}`, { create: true });
}

describeSpaceStore("BrowserSpaceStore (OPFS no Chromium)", async () => new BrowserSpaceStore(await emptyFolder()));

describe("BrowserSpaceStore: casos do navegador", () => {
  it("ignora cópias temporárias .crswap e nomes fora do padrão de um Space", async () => {
    const folder = await emptyFolder();
    const store = new BrowserSpaceStore(folder);
    await store.write("docs/a.yjs", new Uint8Array([1]));
    const docs = await folder.getDirectoryHandle("docs");
    await docs.getFileHandle("a.yjs.crswap", { create: true });
    await docs.getFileHandle("cópia (1).yjs", { create: true });
    expect(await store.list("docs/")).toEqual(["docs/a.yjs"]);
  });

  it("ler um caminho que é pasta devolve null", async () => {
    const store = new BrowserSpaceStore(await emptyFolder());
    await store.write("docs/a.yjs", new Uint8Array([1]));
    expect(await store.read("docs")).toBeNull();
  });

  it("gravações simultâneas no mesmo arquivo nunca se misturam", async () => {
    const store = new BrowserSpaceStore(await emptyFolder());
    const a = new Uint8Array(200_000).fill(1);
    const b = new Uint8Array(100_000).fill(2);
    await Promise.all([store.write("space.yjs", a), store.write("space.yjs", b)]);
    const result = (await store.read("space.yjs")) as Uint8Array;
    expect([a.length, b.length]).toContain(result.length);
    expect(new Set(result).size).toBe(1);
  });

  it("um Space gravado pode ser lido por outro store sobre a mesma pasta", async () => {
    const folder = await emptyFolder();
    await new BrowserSpaceStore(folder).write("space.yjs", new Uint8Array([7, 8]));
    const root = await navigator.storage.getDirectory();
    const again = await root.getDirectoryHandle(folder.name);
    expect(await new BrowserSpaceStore(again).read("space.yjs")).toEqual(new Uint8Array([7, 8]));
  });
});
