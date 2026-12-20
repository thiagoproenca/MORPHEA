import { describe, expect, it } from "vitest";
import { collapsedViews } from "../src/workbench/Sidebar";

const views = ["a", "b", "c", "d", "e"].map((id) => ({ id }));

describe("barra de vistas recolhida", () => {
  it("mostra as primeiras que cabem, deixando lugar para o botão de expandir", () => {
    expect(collapsedViews(views, 4, "a").map((v) => v.id)).toEqual(["a", "b", "c"]);
  });

  it("a vista aberta nunca some: toma o lugar da última visível", () => {
    expect(collapsedViews(views, 4, "e").map((v) => v.id)).toEqual(["a", "b", "e"]);
  });

  it("mesmo sem espaço, mostra pelo menos uma", () => {
    expect(collapsedViews(views, 1, "d").map((v) => v.id)).toEqual(["d"]);
  });
});
