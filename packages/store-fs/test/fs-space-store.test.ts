import { describeSpaceStore } from "@morphea/core/testing";
import { mkdtemp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FsSpaceStore, type FileSystem } from "../src/fs-space-store";

/** O mesmo contrato do Tauri, sobre o disco de verdade, pelo Node. */
const nodeFs: FileSystem = {
  readFile: async (p) => new Uint8Array(await readFile(p)),
  writeFile: (p, d) => writeFile(p, d),
  rename: (a, b) => rename(a, b),
  remove: (p) => rm(p, { force: true }),
  mkdir: async (p) => void (await mkdir(p, { recursive: true })),
  readDir: async (p) =>
    (await readdir(p, { withFileTypes: true })).map((e) => ({ name: e.name, isDirectory: e.isDirectory(), isFile: e.isFile() })),
  exists: async (p) => stat(p).then(() => true, () => false),
};

const emptyFolder = () => mkdtemp(join(tmpdir(), "morphea-"));

describeSpaceStore("FsSpaceStore (disco, Node)", async () => new FsSpaceStore(await emptyFolder(), nodeFs));

describe("FsSpaceStore: casos do disco", () => {
  it("aceita a pasta com barra no fim, inclusive no estilo do Windows", async () => {
    const root = await emptyFolder();
    await new FsSpaceStore(`${root}/`, nodeFs).write("space.yjs", new Uint8Array([1]));
    expect(await new FsSpaceStore(root, nodeFs).read("space.yjs")).toEqual(new Uint8Array([1]));
    expect(new FsSpaceStore("C:\\Users\\Ana\\Faculdade\\", nodeFs).root).toBe("C:\\Users\\Ana\\Faculdade");
  });

  it("gravação que falha no meio deixa o arquivo antigo intacto e não deixa lixo", async () => {
    const root = await emptyFolder();
    const failing: FileSystem = { ...nodeFs, rename: () => Promise.reject(new Error("disco cheio")) };
    await new FsSpaceStore(root, nodeFs).write("space.yjs", new Uint8Array([1, 2, 3]));
    await expect(new FsSpaceStore(root, failing).write("space.yjs", new Uint8Array([9]))).rejects.toThrow("disco cheio");
    expect(await new FsSpaceStore(root, nodeFs).read("space.yjs")).toEqual(new Uint8Array([1, 2, 3]));
    expect(await readdir(root)).toEqual(["space.yjs"]);
  });

  it("lista ignora temporários de gravação, nomes fora do padrão e pastas de outros programas só entram se forem válidas", async () => {
    const root = await emptyFolder();
    const store = new FsSpaceStore(root, nodeFs);
    await store.write("docs/a.yjs", new Uint8Array([1]));
    await writeFile(join(root, "docs", "a.yjs.abc123.morphea-tmp"), "x");
    await writeFile(join(root, "docs", "cópia (1).yjs"), "x");
    await mkdir(join(root, ".obsidian"));
    await writeFile(join(root, ".obsidian", "app.json"), "{}");
    expect(await store.list("docs/")).toEqual(["docs/a.yjs"]);
    expect(await store.list()).toEqual([".obsidian/app.json", "docs/a.yjs"]);
  });
});
