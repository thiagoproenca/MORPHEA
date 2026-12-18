import { describe, expect, it } from "vitest";
import { MemorySpaceStore } from "../src/storage/memory-space-store";
import { assertSpacePath, SpacePathError } from "../src/storage/space-store";

const bytes = (...values: number[]) => new Uint8Array(values);

describe("assertSpacePath", () => {
  it("aceita caminhos relativos comuns", () => {
    for (const path of ["space.yjs", "docs/01J9Z3K8Q4W5E6R7T8Y9U0I1O2.yjs", "assets/ab-cd_1.png", "espelho/Faculdade/Prova 1.md"]) {
      expect(assertSpacePath(path)).toBe(path);
    }
  });

  it("recusa caminhos que saem da pasta do Space", () => {
    for (const path of ["", "/etc/passwd", "../fora", "docs/../../fora", "docs//x", "./space.yjs", "docs\\x", "docs/"]) {
      expect(() => assertSpacePath(path), path).toThrow(SpacePathError);
    }
  });
});

describe("MemorySpaceStore", () => {
  it("devolve null para arquivo inexistente", async () => {
    expect(await new MemorySpaceStore().read("space.yjs")).toBeNull();
  });

  it("grava, lê, lista por prefixo e apaga", async () => {
    const store = new MemorySpaceStore();
    await store.write("space.yjs", bytes(1));
    await store.write("docs/b.yjs", bytes(2));
    await store.write("docs/a.yjs", bytes(3));
    expect(await store.read("docs/a.yjs")).toEqual(bytes(3));
    expect(await store.list("docs/")).toEqual(["docs/a.yjs", "docs/b.yjs"]);
    expect(await store.list()).toEqual(["docs/a.yjs", "docs/b.yjs", "space.yjs"]);
    await store.delete("docs/a.yjs");
    await store.delete("docs/nao-existe.yjs");
    expect(await store.list("docs/")).toEqual(["docs/b.yjs"]);
  });

  it("isola os bytes guardados de mudanças no array de quem chamou", async () => {
    const store = new MemorySpaceStore();
    const data = bytes(1, 2);
    await store.write("x.bin", data);
    data[0] = 9;
    const read = (await store.read("x.bin")) as Uint8Array;
    read[1] = 9;
    expect(await store.read("x.bin")).toEqual(bytes(1, 2));
  });

  it("valida o caminho em toda operação", async () => {
    const store = new MemorySpaceStore();
    await expect(store.write("../x", bytes(1))).rejects.toThrow(SpacePathError);
    await expect(store.read("../x")).rejects.toThrow(SpacePathError);
  });
});
