import type { DocumentSummary } from "@morphea/plugin-api";
import { describe, expect, it } from "vitest";
import { readTypedLink, readTypedWebLink, TYPED_LINK, TYPED_WEB_LINK } from "../src/typed-links";

const docs: DocumentSummary[] = [
  { id: "sql", name: "SQL", docType: "page", path: "Banco" },
  { id: "aula", name: "Aula 1", docType: "page", path: "" },
  { id: "bd", name: "Banco de Dados", docType: "page", path: "", aliases: ["BD"] },
];
const read = (text: string) => {
  const match = text.match(TYPED_LINK);
  return match ? readTypedLink(match, docs, "self", (id) => (id === "sql" ? ["Joins"] : ["Revisão"])) : undefined;
};

describe("link digitado até fechar ]] (como no Obsidian)", () => {
  it("só no fim do que foi digitado, sem atravessar um link pronto", () => {
    expect(read("ver [[SQL]] e")).toBeUndefined();
    expect(read("ver [[a\ufffcb]]")).toBeUndefined();
    expect(read("[[ ]]")).toBeNull();
  });

  it("acha o documento sem acento nem maiúsculas, com título, texto e caminho", () => {
    expect(read("ver [[sql]]")).toEqual({ embed: false, target: "sql", name: "SQL", heading: "", alias: "" });
    expect(read("[[Banco/SQL#Joins|junções]]")).toEqual({ embed: false, target: "sql", name: "SQL", heading: "Joins", alias: "junções" });
    expect(read("[[#revisao]]")).toEqual({ embed: false, target: "", name: "", heading: "Revisão", alias: "" });
    expect(read("[[sql#JOINS]]")?.heading).toBe("Joins");
  });

  it("![[...]] é embed; nome que não existe fica pendente; embutir a si mesma não", () => {
    expect(read("![[Aula 1#Intro]]")).toEqual({ embed: true, target: "aula", name: "Aula 1", heading: "Intro", alias: "" });
    expect(read("[[Prova final]]")).toEqual({ embed: false, target: "", name: "Prova final", heading: "", alias: "" });
    expect(read("![[#Título]]")).toBeNull();
    const self = "![[SQL]]".match(TYPED_LINK);
    expect(self && readTypedLink(self, docs, "sql")).toBeNull();
  });
});

describe("endereço da web entre colchetes ou em [](…) (ADR-042)", () => {
  it("[[https://…]] e ![[https://…]] são sites, com o # do endereço e o texto depois do |", () => {
    expect(read("![[https://www.youtube.com/watch?v=abc#t=1]]")).toEqual({
      embed: true,
      target: "",
      name: "",
      heading: "",
      alias: "",
      web: "https://www.youtube.com/watch?v=abc#t=1",
    });
    expect(read("[[http://pt.wikipedia.org/wiki/SQL|SQL na Wikipédia]]")).toMatchObject({
      embed: false,
      alias: "SQL na Wikipédia",
      web: "https://pt.wikipedia.org/wiki/SQL",
    });
    // Sem http(s):// é nome de documento, mesmo com ponto.
    expect(read("![[foto.png]]")).toMatchObject({ embed: true, name: "foto.png" });
    expect(read("[[javascript:alert(1)]]")).toMatchObject({ name: "javascript:alert(1)" });
  });

  it("![](…) e [texto](…) digitados: só com um endereço da web", () => {
    const web = (text: string) => {
      const match = text.match(TYPED_WEB_LINK);
      return match ? readTypedWebLink(match) : undefined;
    };
    expect(web("veja ![](https://vimeo.com/76979871)")).toMatchObject({ embed: true, web: "https://vimeo.com/76979871" });
    expect(web("[a aula](https://example.com/a)")).toMatchObject({ embed: false, alias: "a aula", web: "https://example.com/a" });
    expect(web("[x](foto.png)")).toBeNull();
    expect(web("[x](javascript:alert(1))")).toBeUndefined();
  });
});

describe("apelido digitado (ADR-047)", () => {
  it("[[Apelido]] aponta para o documento e mostra o apelido; o nome vence o apelido", () => {
    expect(read("[[bd]]")).toEqual({ embed: false, target: "bd", name: "Banco de Dados", heading: "", alias: "bd" });
    expect(read("[[BD|banco]]")).toMatchObject({ target: "bd", alias: "banco" });
    expect(read("![[BD]]")).toMatchObject({ embed: true, target: "bd", alias: "" });
  });
});
