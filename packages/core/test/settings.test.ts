import { describe, expect, it } from "vitest";
import { Settings, SettingsError } from "../src/settings/settings";
import type { SettingDefinition } from "../src/settings/schema";

const theme: SettingDefinition = {
  id: "appearance.theme",
  title: "Tema",
  schema: { type: "enum", default: "system", options: ["system", "light", "dark"] },
};
const fontSize: SettingDefinition = {
  id: "editor.fontSize",
  title: "Tamanho",
  schema: { type: "number", default: 16, min: 10, max: 32, integer: true },
};
const userOnly: SettingDefinition = {
  id: "app.telemetry",
  title: "Só usuário",
  schema: { type: "boolean", default: false },
  scopes: ["user"],
};

function make(): Settings {
  const s = new Settings();
  s.register(theme);
  s.register(fontSize);
  s.register(userOnly);
  return s;
}

describe("Settings: camadas", () => {
  it("Space vence usuário, que vence o padrão", () => {
    const s = make();
    expect(s.inspect("appearance.theme")).toMatchObject({ value: "system", source: "default" });
    s.set("appearance.theme", "dark", "user");
    expect(s.inspect("appearance.theme")).toMatchObject({ value: "dark", source: "user" });
    s.set("appearance.theme", "light", "space");
    expect(s.inspect("appearance.theme")).toMatchObject({ value: "light", source: "space", user: "dark" });
    s.reset("appearance.theme", "space");
    expect(s.get("appearance.theme")).toBe("dark");
  });

  it("recusa valor fora do esquema e escopo não permitido", () => {
    const s = make();
    expect(() => s.set("appearance.theme", "roxo", "user")).toThrow(SettingsError);
    expect(() => s.set("editor.fontSize", 12.5, "user")).toThrow(SettingsError);
    expect(() => s.set("editor.fontSize", 99, "user")).toThrow(SettingsError);
    expect(() => s.set("app.telemetry", true, "space")).toThrow(SettingsError);
    expect(() => s.get("nao.existe")).toThrow(SettingsError);
  });

  it("valor inválido no arquivo é ignorado e listado em problems, sem derrubar nada", () => {
    const s = make();
    s.loadLayer("user", { "appearance.theme": "roxo", "editor.fontSize": 20, "app.telemetry": "sim" });
    s.loadLayer("space", { "app.telemetry": true });
    expect(s.get("appearance.theme")).toBe("system");
    expect(s.get("editor.fontSize")).toBe(20);
    expect(s.get("app.telemetry")).toBe(false);
    expect(s.problems().map((p) => `${p.scope}:${p.id}`).sort()).toEqual([
      "space:app.telemetry",
      "user:app.telemetry",
      "user:appearance.theme",
    ]);
  });

  it("preserva valores de configurações que não estão registradas (plugin desativado)", () => {
    const s = make();
    s.loadLayer("user", { "kanban.colunas": 4, "appearance.theme": "dark" });
    s.set("editor.fontSize", 18, "user");
    expect(s.layer("user")).toEqual({ "appearance.theme": "dark", "editor.fontSize": 18, "kanban.colunas": 4 });
    // O plugin volta e encontra o valor dele.
    s.register({ id: "kanban.colunas", title: "Colunas", schema: { type: "number", default: 3 } });
    expect(s.get("kanban.colunas")).toBe(4);
  });

  it("avisa só quando o valor em vigor muda", () => {
    const s = make();
    const changes: string[][] = [];
    s.events.on("settings.changed", ({ ids }) => changes.push(ids));
    s.set("appearance.theme", "dark", "user");
    s.set("appearance.theme", "dark", "user");
    s.set("appearance.theme", "dark", "space"); // mesmo valor em vigor
    s.loadLayer("space", {});
    s.loadLayer("user", { "appearance.theme": "light" });
    expect(changes).toEqual([["appearance.theme"], ["appearance.theme"]]);
  });

  it("watch avisa por id e registrar ou remover uma configuração também avisa", () => {
    const s = new Settings();
    let calls = 0;
    s.watch(["plugin.x"], () => calls++);
    s.loadLayer("user", { "plugin.x": 5 });
    const stop = s.register({ id: "plugin.x", title: "X", schema: { type: "number", default: 1 } });
    stop();
    expect(calls).toBe(2);
    expect(s.definition("plugin.x")).toBeUndefined();
  });

  it("recusa id malformado, duplicado ou padrão inválido", () => {
    const s = make();
    expect(() => s.register({ ...theme })).toThrow(SettingsError);
    expect(() => s.register({ id: "SemPonto", title: "x", schema: { type: "boolean", default: true } })).toThrow();
    expect(() => s.register({ id: "a.b", title: "x", schema: { type: "color", default: "azul" } })).toThrow();
  });

  it("listas são copiadas na entrada e na saída", () => {
    const s = new Settings();
    s.register({ id: "a.lista", title: "L", schema: { type: "string-list", default: [] } });
    const value = ["x"];
    s.set("a.lista", value, "user");
    value.push("y");
    s.get<string[]>("a.lista").push("z");
    expect(s.get("a.lista")).toEqual(["x"]);
  });
});

describe("aplicar o JSON editado (ADR-039)", () => {
  it("troca a camada e marca para gravar; valor inválido não muda nada", async () => {
    const { Settings } = await import("../src/settings/settings");
    const settings = new Settings();
    settings.register({ id: "a.x", title: "X", schema: { type: "number", default: 1, min: 0 } });
    settings.register({ id: "a.y", title: "Y", schema: { type: "boolean", default: false }, scopes: ["user"] });
    settings.set("a.x", 5, "user");
    const changed: string[] = [];
    settings.events.on("settings.layerChanged", ({ scope }) => changed.push(scope));

    expect(settings.applyLayer("user", { "a.x": -1, "a.y": true })).toEqual([
      { id: "a.x", scope: "user", reason: "mínimo 0" },
    ]);
    expect(settings.get("a.x")).toBe(5);
    expect(settings.applyLayer("space", { "a.y": true })[0]?.reason).toContain("escopo");

    expect(settings.applyLayer("user", { "a.y": true, "outro.plugin": 3 })).toEqual([]);
    expect(settings.get("a.x")).toBe(1);
    expect(settings.get("a.y")).toBe(true);
    expect(settings.layer("user")).toEqual({ "a.y": true, "outro.plugin": 3 });
    expect(changed).toEqual(["user"]);
  });
});
