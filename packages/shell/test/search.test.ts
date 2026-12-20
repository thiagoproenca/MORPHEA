import { MemoryTreeStore, SpaceTree, type NodeId } from "@morphea/core";
import type { IndexedContent } from "@morphea/plugin-api";
import { describe, expect, it } from "vitest";
import type { LinkIndex } from "../src/knowledge/link-index";
import { findMarks, queryTerms, SearchIndex, snippetsFor } from "../src/knowledge/search-index";

function setup() {
  let n = 0;
  const tree = new SpaceTree(new MemoryTreeStore(), { newId: () => `n${++n}` });
  let emit: (id: NodeId, content: IndexedContent | null) => void = () => undefined;
  const links = { onContent: (l: typeof emit) => ((emit = l), () => undefined) } as unknown as LinkIndex;
  const search = new SearchIndex(tree, links);
  return { tree, search, content: (id: NodeId, c: IndexedContent | null) => emit(id, c) };
}

describe("termos e destaques", () => {
  it("ignora acentos e maiúsculas", () => {
    expect(queryTerms("Cálculo  II, integrais!")).toEqual(["calculo", "ii", "integrais"]);
  });

  it("marca o começo de palavras, sem acento, mantendo as posições do texto original", () => {
    const text = "Lista de Cálculo: integrais por partes";
    const marks = findMarks(text, ["calc", "parte"]);
    expect(marks.map(([a, b]) => text.slice(a, b))).toEqual(["Cálc", "parte"]);
    // "ntegrais" não conta: não é começo de palavra.
    expect(findMarks(text, ["ntegrais"])).toEqual([]);
  });

  it("corta linhas longas em volta da primeira ocorrência", () => {
    const long = `${"palavra ".repeat(40)}normalização ${"fim ".repeat(30)}`;
    const [snippet] = snippetsFor(`curta\n${long}`, ["normalizacao"]);
    expect(snippet?.text.startsWith("…")).toBe(true);
    expect(snippet?.text.endsWith("…")).toBe(true);
    const [a, b] = snippet?.marks[0] ?? [0, 0];
    expect(snippet?.text.slice(a, b)).toBe("normalização");
  });
});

describe("SearchIndex", () => {
  it("acha pelo nome, pelo texto, pelos títulos e pelas propriedades", () => {
    const { tree, search, content } = setup();
    const bd = tree.createStructure({ kind: "project", name: "Banco de Dados" });
    const p2 = tree.createDocument({ name: "P2 — SQL", docType: "page", parentId: bd.id });
    const calc = tree.createDocument({ name: "Cálculo", docType: "page" });
    content(p2.id, { text: "Consultas com JOIN\nSubconsultas correlacionadas", headings: ["Consultas"] });
    content(calc.id, { text: "Integrais por partes" });
    tree.setProperty(calc.id, "assuntos", ["integral", "limite"], "tags");

    expect(search.search("calculo").map((h) => h.id)).toEqual([calc.id]);
    const join = search.search("join");
    expect(join.map((h) => h.id)).toEqual([p2.id]);
    expect(join[0]?.path).toBe("Banco de Dados");
    expect(join[0]?.snippets[0]?.text).toBe("Consultas com JOIN");
    expect(search.search("limite").map((h) => h.id)).toEqual([calc.id]);
    // Todas as palavras precisam aparecer.
    expect(search.search("consultas integrais")).toEqual([]);
    // Prefixo e pequeno erro de digitação.
    expect(search.search("subcons").map((h) => h.id)).toEqual([p2.id]);
    expect(search.search("integrias").map((h) => h.id)).toEqual([calc.id]);
  });

  it("acompanha renomear, editar, lixeira e apagar", () => {
    const { tree, search, content } = setup();
    const doc = tree.createDocument({ name: "Rascunho", docType: "page" });
    content(doc.id, { text: "texto antigo" });
    expect(search.search("antigo")).toHaveLength(1);

    content(doc.id, { text: "texto novo" });
    expect(search.search("antigo")).toEqual([]);
    tree.rename(doc.id, "Ideias");
    expect(search.search("ideias").map((h) => h.name)).toEqual(["Ideias"]);

    tree.moveToTrash(doc.id);
    expect(search.search("novo")).toEqual([]);
    tree.restore(doc.id);
    expect(search.search("novo")).toHaveLength(1);

    tree.moveToTrash(doc.id);
    tree.purge(doc.id);
    content(doc.id, null);
    expect(search.size).toBe(0);
  });

  it("documento novo aparece pelo nome antes de ter conteúdo", () => {
    const { tree, search } = setup();
    tree.createDocument({ name: "Agenda da semana", docType: "page" });
    expect(search.search("agenda")).toHaveLength(1);
  });
});
