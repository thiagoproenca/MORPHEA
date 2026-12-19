import { Settings, type TreeNode } from "@morphea/core";
import { PluginHost, type Workspace } from "@morphea/plugin-api";
import { describe, expect, it } from "vitest";
import { createTodayPlugin, formatDate } from "../src/index";

function setup(withEditor = true) {
  const inserted: string[] = [];
  const node = { id: "d1", name: "Ideias", docType: "note" } as TreeNode;
  const workspace: Workspace = {
    activeEditor: () =>
      withEditor ? { node, docType: "note", instance: { dispose() {}, insertText: (t) => inserted.push(t) } } : undefined,
    notify: () => undefined,
    documents: () => [],
    resolveLink: (link) => ({ status: "missing", name: link.name }),
    followLink: async () => null,
    onDocumentsChange: () => () => undefined,
  };
  const settings = new Settings();
  const host = new PluginHost({ settings, workspace });
  return { host, settings, inserted };
}

describe("Plugin de exemplo: Data de hoje", () => {
  it("formata nos três formatos", () => {
    const d = new Date(2026, 11, 18);
    expect(formatDate(d, "iso")).toBe("2026-12-18");
    expect(formatDate(d, "br")).toBe("18/12/2026");
    expect(formatDate(d, "long")).toBe("18 de dezembro de 2026");
  });

  it("insere a data no editor ativo pelo comando e pelo atalho, no formato configurado", async () => {
    const { host, settings, inserted } = setup();
    await host.add(createTodayPlugin(() => new Date(2026, 11, 18)), { builtIn: true });
    expect(host.status("today")?.state).toBe("active");
    expect(await host.executeCommand("today.insert")).toBe(true);
    settings.set("today.format", "br", "user");
    const command = host.keybindings().commandFor("Ctrl+Shift+D".replace("Ctrl", "Mod"));
    expect(command).toBe("today.insert");
    await host.executeCommand(command as string);
    expect(inserted).toEqual(["2026-12-18", "18/12/2026"]);
  });

  it("fica indisponível sem editor ativo", async () => {
    const { host, inserted } = setup(false);
    await host.add(createTodayPlugin(), { builtIn: true });
    expect(await host.executeCommand("today.insert")).toBe(false);
    expect(inserted).toEqual([]);
  });

  it("como plugin da comunidade, só roda fora do modo restrito e ativo no Space", async () => {
    const { host, settings } = setup();
    await host.add(createTodayPlugin());
    expect(host.status("today")?.state).toBe("inactive");
    settings.set("plugins.restrictedMode", false, "user");
    await host.sync();
    expect(host.status("today")?.state).toBe("inactive");
    settings.set("plugins.enabled", ["today"], "space");
    await host.sync();
    expect(host.status("today")?.state).toBe("active");
    expect(host.commands.has("today.insert")).toBe(true);
    settings.set("plugins.enabled", [], "space");
    await host.sync();
    expect(host.commands.has("today.insert")).toBe(false);
    expect(settings.definition("today.format")).toBeUndefined();
  });
});
