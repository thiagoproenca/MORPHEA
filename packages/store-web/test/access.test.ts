import { MemorySpaceStore } from "@morphea/core";
import { describe, expect, it } from "vitest";
import {
  deleteBrowserStorageFolder,
  listBrowserStorageFolders,
  openBrowserStorageFolder,
  queryWriteAccess,
  requestWriteAccess,
  supportsFolderAccess,
} from "../src/access";
import { BrowserSpaceStore } from "../src/browser-space-store";
import { copyFilesInto, type FolderFile } from "../src/copy";
import { SpaceFolderRegistry } from "../src/registry";

const file = (path: string, ...values: number[]): FolderFile => ({
  webkitRelativePath: path,
  arrayBuffer: async () => new Uint8Array(values).buffer,
});

describe("Armazenamento do navegador", () => {
  it("cria, lista e apaga pastas de Space", async () => {
    const key = `S${Date.now()}`;
    const folder = await openBrowserStorageFolder(key);
    await new BrowserSpaceStore(folder).write("space.yjs", new Uint8Array([1]));
    expect(await listBrowserStorageFolders()).toContain(key);
    const reopened = await openBrowserStorageFolder(key);
    expect(await new BrowserSpaceStore(reopened).read("space.yjs")).toEqual(new Uint8Array([1]));
    await deleteBrowserStorageFolder(key);
    await deleteBrowserStorageFolder(key);
    expect(await listBrowserStorageFolders()).not.toContain(key);
  });

  it("recusa chaves que sairiam da pasta de Spaces", async () => {
    await expect(openBrowserStorageFolder("../x")).rejects.toThrow();
    await expect(deleteBrowserStorageFolder("")).rejects.toThrow();
  });

  it("pasta do armazenamento do navegador já tem permissão de escrita", async () => {
    const folder = await openBrowserStorageFolder(`P${Date.now()}`);
    expect(await queryWriteAccess(folder)).toBe("granted");
    expect(await requestWriteAccess(folder)).toBe("granted");
  });

  it("o Chromium oferece o seletor de pastas", () => {
    expect(supportsFolderAccess()).toBe(true);
  });
});

describe("copyFilesInto (Firefox e Safari)", () => {
  it("copia tirando o nome da pasta escolhida e pula nomes fora do padrão", async () => {
    const target = new MemorySpaceStore();
    const result = await copyFilesInto(
      [file("Faculdade/space.yjs", 1), file("Faculdade/docs/a.yjs", 2), file("Faculdade/docs/cópia (1).yjs", 3)],
      target,
    );
    expect(result).toEqual({ copied: ["docs/a.yjs", "space.yjs"], skipped: ["Faculdade/docs/cópia (1).yjs"] });
    expect(await target.read("docs/a.yjs")).toEqual(new Uint8Array([2]));
  });
});

describe("SpaceFolderRegistry", () => {
  it("lembra a pasta entre aberturas do banco, mais recente primeiro, e esquece", async () => {
    const dbName = `morphea-teste-${Date.now()}`;
    const a = await openBrowserStorageFolder(`A${Date.now()}`);
    const b = await openBrowserStorageFolder(`B${Date.now()}`);
    const registry = new SpaceFolderRegistry(dbName);
    await registry.remember("space-a", a, { now: 100 });
    await registry.remember("space-b", b, { now: 200, name: "Faculdade", kind: "browser" });
    registry.close();

    const reopened = new SpaceFolderRegistry(dbName);
    expect((await reopened.list()).map((f) => [f.key, f.name, f.kind])).toEqual([
      ["space-b", "Faculdade", "browser"],
      ["space-a", a.name, "disk"],
    ]);
    const found = await reopened.get("space-a");
    expect(found?.name).toBe(a.name);
    expect(await found?.handle.isSameEntry(a)).toBe(true);
    await reopened.forget("space-a");
    expect(await reopened.get("space-a")).toBeUndefined();
    reopened.close();
    indexedDB.deleteDatabase(dbName);
  });
});
