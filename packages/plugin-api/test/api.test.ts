import { describe, expect, it } from "vitest";
import { formatKeybinding, keybindingFromEvent, KeybindingTable, normalizeKeybinding } from "../src/keybindings";
import { checkManifest, isValidPluginId } from "../src/manifest";
import { isApiCompatible } from "../src/version";

describe("Compatibilidade da API", () => {
  it("antes da 1.0, o número do meio quebra", () => {
    expect(isApiCompatible("0.1.0", "0.1.3")).toBe(true);
    expect(isApiCompatible("0.1.4", "0.1.3")).toBe(false);
    expect(isApiCompatible("0.1.0", "0.2.0")).toBe(false);
  });
  it("depois da 1.0, só o primeiro número quebra", () => {
    expect(isApiCompatible("1.2.0", "1.5.0")).toBe(true);
    expect(isApiCompatible("1.5.1", "1.5.0")).toBe(false);
    expect(isApiCompatible("1.6.0", "1.5.9")).toBe(false);
    expect(isApiCompatible("1.0.0", "2.0.0")).toBe(false);
    expect(isApiCompatible("um", "1.0.0")).toBe(false);
  });
});

describe("Manifesto", () => {
  it("aceita um manifesto completo e aponta cada problema", () => {
    expect(checkManifest({ id: "kanban", name: "Kanban", version: "1.0.0", minApiVersion: "0.1.0", permissions: ["network"] })).toEqual([]);
    expect(checkManifest({ id: "Kanban!", name: "", version: "1", minApiVersion: "x", permissions: ["tudo"] })).toHaveLength(5);
  });
  it("não deixa plugin usar prefixo do núcleo", () => {
    expect(isValidPluginId("appearance")).toBe(false);
    expect(isValidPluginId("editor")).toBe(false);
    expect(isValidPluginId("ana-tarefas")).toBe(true);
  });
});

describe("Atalhos", () => {
  it("normaliza ordem, apelidos e maiúsculas", () => {
    expect(normalizeKeybinding("shift+cmd+p")).toBe("Mod+Shift+P");
    expect(normalizeKeybinding("Ctrl+\\")).toBe("Ctrl+\\");
    expect(normalizeKeybinding("Mod+escape")).toBe("Mod+Escape");
    expect(normalizeKeybinding("Mod++")).toBe("Mod++");
    expect(normalizeKeybinding("Mod+Mod+P")).toBeNull();
    expect(normalizeKeybinding("Hyper+P")).toBeNull();
    expect(normalizeKeybinding("Mod+")).toBeNull();
  });

  it("lê a tecla física com Alt e Shift, e Mod é Cmd no Mac", () => {
    const base = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
    expect(keybindingFromEvent({ ...base, key: "P", code: "KeyP", metaKey: true, shiftKey: true }, true)).toBe("Mod+Shift+P");
    expect(keybindingFromEvent({ ...base, key: "π", code: "KeyP", altKey: true }, true)).toBe("Alt+P");
    expect(keybindingFromEvent({ ...base, key: "p", code: "KeyP", ctrlKey: true }, false)).toBe("Mod+P");
    expect(keybindingFromEvent({ ...base, key: "p", code: "KeyP", ctrlKey: true }, true)).toBe("Ctrl+P");
    expect(keybindingFromEvent({ ...base, key: "Shift", shiftKey: true }, false)).toBeNull();
  });

  it("mostra o atalho do jeito de cada sistema", () => {
    expect(formatKeybinding("Mod+Shift+P", true)).toBe("⌘⇧P");
    expect(formatKeybinding("Mod+Shift+P", false)).toBe("Ctrl+Shift+P");
  });

  it("aplica as escolhas do usuário e aponta conflitos", () => {
    const table = new KeybindingTable(
      [
        { id: "a.paleta", keybinding: "Mod+Shift+P" },
        { id: "b.x", keybinding: "Mod+B" },
        { id: "c.y", keybinding: "Mod+K" },
        { id: "d.z" },
      ],
      { "b.x": null, "d.z": "mod+k" },
    );
    expect(table.commandFor("Mod+Shift+P")).toBe("a.paleta");
    expect(table.keybindingFor("b.x")).toBeUndefined();
    expect(table.commandFor("Mod+K")).toBe("d.z");
    expect(table.conflicts()).toEqual([{ keybinding: "Mod+K", commands: ["c.y", "d.z"] }]);
  });
});
