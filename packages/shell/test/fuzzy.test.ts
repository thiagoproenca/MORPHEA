import { describe, expect, it } from "vitest";
import { fuzzyMatch, rankBy } from "../src/workbench/fuzzy";

describe("Busca da paleta", () => {
  it("exige as letras em ordem e ignora acentos e maiúsculas", () => {
    expect(fuzzyMatch("calc", "Cálculo II")).not.toBeNull();
    expect(fuzzyMatch("CALC", "cálculo")?.positions).toEqual([0, 1, 2, 3]);
    expect(fuzzyMatch("lac", "Cálculo")).toBeNull();
  });

  it("começo de palavra e letras seguidas vencem letras espalhadas", () => {
    const ranked = rankBy(["Geral: Paleta de comandos", "Preferências: Tema claro"], "tema", (x) => x);
    expect(ranked.map((r) => r.item)).toEqual(["Preferências: Tema claro", "Geral: Paleta de comandos"]);
  });

  it("sem busca, mantém a ordem original", () => {
    expect(rankBy(["b", "a"], "", (x) => x).map((r) => r.item)).toEqual(["b", "a"]);
  });
});
