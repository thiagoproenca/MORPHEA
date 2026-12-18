import { describe, expect, it } from "vitest";
import { listCssSnippets, loadCssSnippets } from "../src/appearance/snippets";
import { MemorySpaceStore } from "../src/storage/memory-space-store";

const encode = (s: string) => new TextEncoder().encode(s);

describe("Snippets CSS", () => {
  it("lista os .css da pasta e carrega os ativos na ordem pedida, recusando os que buscam na rede", async () => {
    const store = new MemorySpaceStore();
    await store.write(".morphea/snippets/abas-finas.css", encode(".mo-tab { height: 28px; }"));
    await store.write(".morphea/snippets/espiao.css", encode("input { background: url(https://x.com) }"));
    await store.write(".morphea/snippets/leia-me.txt", encode("x"));
    await store.write(".morphea/snippets/sub/x.css", encode("a{}"));
    expect(await listCssSnippets(store)).toEqual(["abas-finas", "espiao"]);
    const loaded = await loadCssSnippets(store, ["espiao", "abas-finas", "sumiu", "../fora"]);
    expect(loaded.map((s) => [s.name, s.css !== "", s.problems.length > 0])).toEqual([
      ["espiao", false, true],
      ["abas-finas", true, false],
      ["sumiu", false, true],
      ["../fora", false, true],
    ]);
  });
});
