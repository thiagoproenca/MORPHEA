import { describe, expect, it } from "vitest";
import { findTags, normalizeTag, tagMatches } from "../src/tags";

describe("tags no texto (ADR-048)", () => {
  it("como no Obsidian: no começo de palavra, com pelo menos uma letra, aninhadas com /", () => {
    expect(findTags("#sql e #banco/joins, (#prova) #2024 #a1 a#b # título https://x.com/#ancora #fim/")).toEqual([
      { tag: "sql", start: 0, end: 4 },
      { tag: "banco/joins", start: 7, end: 19 },
      { tag: "prova", start: 22, end: 28 },
      { tag: "a1", start: 36, end: 39 },
      { tag: "fim", start: 75, end: 79 },
    ]);
    expect(findTags("#Revisão_final!")).toEqual([{ tag: "Revisão_final", start: 0, end: 14 }]);
  });

  it("compara sem # e sem acento; a tag de dentro conta na de fora", () => {
    expect(normalizeTag("#Revisão/")).toBe("revisao");
    expect(tagMatches("Banco/SQL", "#banco")).toBe(true);
    expect(tagMatches("banco", "banco/sql")).toBe(false);
    expect(tagMatches("bancodados", "banco")).toBe(false);
    expect(tagMatches("x", "")).toBe(false);
  });
});
