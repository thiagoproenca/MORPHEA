import { describe, expect, it } from "vitest";
import {
  isBarCollapsed,
  LAYOUT_SETTINGS,
  moveView,
  placeViews,
  readLayout,
  resetLayout,
  saveViewPlacement,
  setBarCollapsed,
  setLayout,
} from "../src/layout/layout";
import { Settings } from "../src/settings/settings";

const VIEWS = [
  { id: "explorer", defaultLocation: "left" },
  { id: "trash", defaultLocation: "left" },
  { id: "backlinks", defaultLocation: "right" },
];

function settings(): Settings {
  const s = new Settings();
  for (const d of LAYOUT_SETTINGS) s.register(d);
  return s;
}

describe("disposição: onde fica cada vista", () => {
  it("sem nada configurado, cada vista vai para o lado que pede", () => {
    expect(placeViews(readLayout(settings()), VIEWS)).toEqual({ left: ["explorer", "trash"], right: ["backlinks"] });
  });

  it("o que está listado vale, na ordem; ausentes são ignorados e o resto vai para o padrão", () => {
    const s = settings();
    s.set("layout.rightViews", ["plugin.grafo", "explorer"], "user");
    s.set("layout.leftViews", ["backlinks"], "user");
    expect(placeViews(readLayout(s), VIEWS)).toEqual({ left: ["backlinks", "trash"], right: ["explorer"] });
  });

  it("uma vista listada nos dois lados fica na esquerda", () => {
    const s = settings();
    s.set("layout.leftViews", ["trash"], "user");
    s.set("layout.rightViews", ["trash", "backlinks"], "user");
    expect(placeViews(readLayout(s), VIEWS)).toEqual({ left: ["trash", "explorer"], right: ["backlinks"] });
  });

  it("mover leva a vista para o lado e a posição pedidos, e guarda vistas de plugins desativados", () => {
    const s = settings();
    s.set("layout.rightViews", ["plugin.grafo"], "user");
    const placement = moveView(readLayout(s), VIEWS, "backlinks", "left", 0);
    expect(placement).toEqual({ left: ["backlinks", "explorer", "trash"], right: ["plugin.grafo"] });
    saveViewPlacement(s, placement);
    expect(placeViews(readLayout(s), VIEWS)).toEqual({ left: ["backlinks", "explorer", "trash"], right: [] });
  });
});

describe("disposição: configurações", () => {
  it("padrão: barra no topo da lateral, as duas laterais fixas", () => {
    const c = readLayout(settings());
    expect(c.barPosition).toBe("top");
    expect(c.left.mode).toBe("docked");
    expect(c.right.mode).toBe("docked");
  });

  it("é do app: grava no usuário e um Space não consegue mudar", () => {
    const s = settings();
    setLayout(s, "layout.barPosition", "outer");
    expect(s.has("layout.barPosition", "user")).toBe(true);
    for (const id of ["layout.barPosition", "layout.leftMode", "layout.leftViews", "layout.collapsedBars"]) {
      expect(() => s.set(id, s.get(id), "space")).toThrow();
    }
  });

  it("recolher e expandir uma barra", () => {
    const s = settings();
    expect(isBarCollapsed(s, "left")).toBe(false);
    setBarCollapsed(s, "left", true);
    setBarCollapsed(s, "right", true);
    setBarCollapsed(s, "left", false);
    expect(s.get("layout.collapsedBars")).toEqual(["right"]);
  });

  it("restaurar volta tudo ao padrão", () => {
    const s = settings();
    s.set("layout.barPosition", "hidden", "user");
    s.set("layout.rightMode", "floating", "user");
    setBarCollapsed(s, "left", true);
    resetLayout(s);
    expect(isBarCollapsed(s, "left")).toBe(false);
    expect(readLayout(s).barPosition).toBe("top");
    expect(readLayout(s).right.mode).toBe("docked");
  });

  it("recusa posições que não existem", () => {
    expect(() => settings().set("layout.barPosition", "diagonal", "user")).toThrow();
  });
});
