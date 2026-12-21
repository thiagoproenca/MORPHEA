import { describe, expect, it } from "vitest";
import { aliasesOf, propertyTags, isIsoDate, readAs, typeOfValue } from "../src/properties/types";
import { TreeError } from "../src/tree/errors";
import { makeTree } from "./helpers";

describe("valores de propriedade", () => {
  it("reconhece datas de verdade", () => {
    expect(isIsoDate("2026-11-06")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("06/11/2026")).toBe(false);
  });

  it("o valor sugere o tipo de uma propriedade nova", () => {
    expect(typeOfValue("em andamento")).toBe("text");
    expect(typeOfValue("2026-11-06")).toBe("date");
    expect(typeOfValue(["a", "b"])).toBe("list");
    expect(typeOfValue({ name: "Prova 1" })).toBe("link");
  });

  it("ler como outro tipo converte o que dá, e o resto vira inválido sem perder o valor", () => {
    expect(readAs(["SQL", "ER"], "text")).toEqual({ ok: true, value: "SQL, ER" });
    expect(readAs("SQL", "tags")).toEqual({ ok: true, value: ["SQL"] });
    expect(readAs("", "list")).toEqual({ ok: true, value: [] });
    expect(readAs("Prova 1", "link")).toEqual({ ok: true, value: { name: "Prova 1" } });
    expect(readAs({ target: "x", name: "Prova 1" }, "text")).toEqual({ ok: true, value: "Prova 1" });
    expect(readAs("amanhã", "date")).toEqual({ ok: false, raw: "amanhã", text: "amanhã" });
    expect(readAs(" 2026-11-06 ", "date")).toEqual({ ok: true, value: "2026-11-06" });
  });

  it("vazio vale para qualquer tipo (propriedade recém-criada que mudou de tipo)", () => {
    expect(readAs("", "date")).toEqual({ ok: true, value: "" });
    expect(readAs("", "link")).toEqual({ ok: true, value: { name: "" } });
    expect(readAs([], "date")).toEqual({ ok: true, value: "" });
    expect(readAs({ name: "" }, "tags")).toEqual({ ok: true, value: [] });
  });
});

describe("propriedades na árvore", () => {
  it("o primeiro uso define o tipo para o Space inteiro", () => {
    const { tree } = makeTree();
    const a = tree.createDocument({ name: "A", docType: "page" });
    const b = tree.createDocument({ name: "B", docType: "page" });
    tree.setProperty(a.id, "prazo", "2026-11-06");
    expect(tree.propertyType("prazo")).toBe("date");
    // Em outro item, o mesmo nome continua data, mesmo com outro valor.
    tree.setProperty(b.id, "prazo", "", "text");
    expect(tree.propertyType("prazo")).toBe("date");
    expect(tree.get(a.id)?.properties).toEqual({ prazo: "2026-11-06" });
  });

  it("qualquer item pode ter propriedades, inclusive projetos", () => {
    const { tree } = makeTree();
    const bd = tree.createStructure({ kind: "project", name: "Banco de Dados" });
    tree.setProperty(bd.id, "status", "em andamento");
    tree.setProperty(bd.id, "tags", ["faculdade"], "tags");
    expect(tree.get(bd.id)?.properties).toEqual({ status: "em andamento", tags: ["faculdade"] });
    expect(tree.propertyType("tags")).toBe("tags");
  });

  it("tirar a última propriedade deixa o item sem o campo", () => {
    const { tree } = makeTree();
    const a = tree.createDocument({ name: "A", docType: "page" });
    tree.setProperty(a.id, "status", "x");
    tree.removeProperty(a.id, "status");
    expect(tree.get(a.id)?.properties).toBeUndefined();
    expect(tree.propertyType("status")).toBe("text");
  });

  it("mudar o tipo não reescreve valores e avisa os itens que usam a propriedade", () => {
    const { tree } = makeTree();
    const a = tree.createDocument({ name: "A", docType: "page" });
    const b = tree.createDocument({ name: "B", docType: "page" });
    tree.setProperty(a.id, "assunto", "SQL");
    const changed: string[][] = [];
    tree.events.on("tree.changed", ({ ids }) => changed.push([...ids]));
    tree.setPropertyType("assunto", "tags");
    expect(tree.get(a.id)?.properties?.assunto).toBe("SQL");
    expect(changed).toEqual([[a.id]]);
    expect(b.properties).toBeUndefined();
  });

  it("renomear numa propriedade leva o valor e o tipo", () => {
    const { tree } = makeTree();
    const a = tree.createDocument({ name: "A", docType: "page" });
    tree.setProperty(a.id, "prazo", "2026-11-06");
    tree.renameProperty(a.id, "prazo", "entrega");
    expect(tree.get(a.id)?.properties).toEqual({ entrega: "2026-11-06" });
    expect(tree.propertyType("entrega")).toBe("date");
    tree.setProperty(a.id, "status", "x");
    expect(() => tree.renameProperty(a.id, "status", "entrega")).toThrow(TreeError);
  });

  it("recusa nomes vazios ou com quebra de linha e valores fora do formato", () => {
    const { tree } = makeTree();
    const a = tree.createDocument({ name: "A", docType: "page" });
    expect(() => tree.setProperty(a.id, "  ", "x")).toThrow(TreeError);
    expect(() => tree.setProperty(a.id, "a\nb", "x")).toThrow(TreeError);
    expect(() => tree.setProperty(a.id, "n", 3 as never)).toThrow(TreeError);
  });

  it("sugere valores já usados", () => {
    const { tree } = makeTree();
    const a = tree.createDocument({ name: "A", docType: "page" });
    const b = tree.createDocument({ name: "B", docType: "page" });
    tree.setProperty(a.id, "tags", ["sql", "prova"], "tags");
    tree.setProperty(b.id, "tags", ["er", "sql"]);
    expect(tree.propertyValues("tags")).toEqual(["er", "prova", "sql"]);
  });
});

describe("propriedades padrão (ADR-047)", () => {
  it("aliases é sempre lista: ganha o tipo ao ser criada e não muda de tipo", () => {
    const { tree } = makeTree();
    const a = tree.createDocument({ name: "Banco de Dados", docType: "page" });
    tree.setProperty(a.id, "aliases", "BD");
    expect(tree.propertyType("aliases")).toBe("list");
    expect(() => tree.setPropertyType("aliases", "text")).toThrow(TreeError);
    tree.setProperty(a.id, "aliases", ["BD", "  ", "SGBD"]);
    expect(aliasesOf(tree.get(a.id)?.properties)).toEqual(["BD", "SGBD"]);
    expect(aliasesOf({ aliases: "só um" })).toEqual(["só um"]);
    expect(aliasesOf(undefined)).toEqual([]);
  });
});

describe("tags como propriedade padrão (ADR-048)", () => {
  it("tags é sempre do tipo Tags; a leitura tira o # e aceita texto", () => {
    const { tree } = makeTree();
    const a = tree.createDocument({ name: "Aula", docType: "page" });
    tree.setProperty(a.id, "tags", ["#sql", "prova"]);
    expect(tree.propertyType("tags")).toBe("tags");
    expect(propertyTags(tree.get(a.id)?.properties)).toEqual(["sql", "prova"]);
    expect(propertyTags({ tags: "#a, b  c" })).toEqual(["a", "b", "c"]);
  });
});
