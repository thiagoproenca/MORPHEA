import type { DocumentSummary } from "@morphea/plugin-api";
import { describe, expect, it } from "vitest";
import { readTypedLink, TYPED_LINK } from "../src/typed-links";

const docs: DocumentSummary[] = [
  { id: "sql", name: "SQL", docType: "page", path: "Banco" },
  { id: "aula", name: "Aula 1", docType: "page", path: "" },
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
