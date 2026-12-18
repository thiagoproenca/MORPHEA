/**
 * Contrato de `SpaceStore`: os mesmos testes para todo adaptador
 * (memória no Node, navegador no Chrome, desktop no Tauri).
 *
 * Fica fora de `src/` porque importa o Vitest; o app nunca carrega este arquivo.
 * Uso: `describeSpaceStore("Nome", async () => novoStoreVazio())`.
 */
import { describe, expect, it } from "vitest";
import { SpacePathError, type SpaceStore } from "../src/storage/space-store";

const bytes = (...values: number[]) => new Uint8Array(values);

export function describeSpaceStore(name: string, makeEmptyStore: () => Promise<SpaceStore>): void {
  describe(`Contrato de SpaceStore: ${name}`, () => {
    it("devolve null para arquivo inexistente, também dentro de pasta inexistente", async () => {
      const store = await makeEmptyStore();
      expect(await store.read("space.yjs")).toBeNull();
      expect(await store.read("docs/nada.yjs")).toBeNull();
    });

    it("grava e lê de volta, criando as pastas que faltam", async () => {
      const store = await makeEmptyStore();
      await store.write("docs/a.yjs", bytes(1, 2, 3));
      expect(await store.read("docs/a.yjs")).toEqual(bytes(1, 2, 3));
      await store.write("espelho/Faculdade/Prova 1.md", bytes(4));
      expect(await store.read("espelho/Faculdade/Prova 1.md")).toEqual(bytes(4));
    });

    it("sobrescreve o arquivo inteiro, inclusive com conteúdo menor", async () => {
      const store = await makeEmptyStore();
      await store.write("space.yjs", bytes(1, 2, 3, 4, 5));
      await store.write("space.yjs", bytes(9));
      expect(await store.read("space.yjs")).toEqual(bytes(9));
    });

    it("grava arquivo vazio", async () => {
      const store = await makeEmptyStore();
      await store.write("vazio.bin", new Uint8Array(0));
      expect(await store.read("vazio.bin")).toEqual(new Uint8Array(0));
    });

    it("lista por prefixo, em ordem, incluindo subpastas", async () => {
      const store = await makeEmptyStore();
      await store.write("space.yjs", bytes(1));
      await store.write("docs/b.yjs", bytes(2));
      await store.write("docs/a.yjs", bytes(3));
      await store.write("assets/ab/cd.png", bytes(4));
      expect(await store.list("docs/")).toEqual(["docs/a.yjs", "docs/b.yjs"]);
      expect(await store.list("assets/")).toEqual(["assets/ab/cd.png"]);
      expect(await store.list()).toEqual(["assets/ab/cd.png", "docs/a.yjs", "docs/b.yjs", "space.yjs"]);
      expect(await store.list("nada/")).toEqual([]);
    });

    it("apaga, e apagar o que não existe não falha", async () => {
      const store = await makeEmptyStore();
      await store.write("docs/a.yjs", bytes(1));
      await store.delete("docs/a.yjs");
      await store.delete("docs/a.yjs");
      await store.delete("pasta-inexistente/x.yjs");
      expect(await store.read("docs/a.yjs")).toBeNull();
      expect(await store.list("docs/")).toEqual([]);
    });

    it("isola os bytes guardados do array de quem chamou", async () => {
      const store = await makeEmptyStore();
      const data = bytes(1, 2);
      await store.write("x.bin", data);
      data[0] = 9;
      const read = (await store.read("x.bin")) as Uint8Array;
      read[1] = 9;
      expect(await store.read("x.bin")).toEqual(bytes(1, 2));
    });

    it("recusa caminhos que saem da pasta do Space", async () => {
      const store = await makeEmptyStore();
      await expect(store.write("../fora.yjs", bytes(1))).rejects.toBeInstanceOf(SpacePathError);
      await expect(store.read("/etc/passwd")).rejects.toBeInstanceOf(SpacePathError);
      await expect(store.delete("docs/../../x")).rejects.toBeInstanceOf(SpacePathError);
    });

    it("guarda 1 MB sem perder bytes", async () => {
      const store = await makeEmptyStore();
      const big = new Uint8Array(1024 * 1024);
      for (let i = 0; i < big.length; i++) big[i] = (i * 31) & 255;
      await store.write("docs/grande.yjs", big);
      expect(await store.read("docs/grande.yjs")).toEqual(big);
    });
  });
}
