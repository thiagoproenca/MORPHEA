import { Settings, type TreeNode } from "@morphea/core";
import { describe, expect, it } from "vitest";
import type { EditorInstance, Workspace } from "../src/contributions";
import { definePlugin, PluginHost, type PluginContext } from "../src/host";
import { PLUGIN_API_VERSION } from "../src/version";

const manifest = (id: string, minApiVersion = PLUGIN_API_VERSION) => ({ id, name: id, version: "1.0.0", minApiVersion });

function setup(active?: { docType: string; instance: EditorInstance }) {
  const notices: string[] = [];
  const errors: string[] = [];
  const workspace: Workspace = {
    activeEditor: () => (active ? { node: { id: "d1" } as TreeNode, ...active } : undefined),
    notify: (m) => notices.push(m),
    documents: () => [],
    resolveLink: (link) => ({ status: "missing", name: link.name }),
    followLink: async () => null,
    onDocumentsChange: () => () => undefined,
  };
  const settings = new Settings();
  const host = new PluginHost({ settings, workspace, onError: (id) => errors.push(id) });
  return { host, settings, notices, errors };
}

describe("PluginHost", () => {
  it("plugin que falha ao ativar não deixa nada registrado e não afeta os outros", async () => {
    const { host, errors } = setup();
    await host.add(
      definePlugin({
        manifest: manifest("quebrado"),
        activate(ctx) {
          ctx.registerCommand({ id: "quebrado.a", title: "A", run() {} });
          ctx.registerSetting({ id: "quebrado.b", title: "B", schema: { type: "boolean", default: true } });
          throw new Error("bug");
        },
      }),
      { builtIn: true },
    );
    await host.add(
      definePlugin({ manifest: manifest("bom"), activate: (ctx) => void ctx.registerCommand({ id: "bom.a", title: "A", run() {} }) }),
      { builtIn: true },
    );
    expect(host.status("quebrado")).toMatchObject({ state: "failed" });
    expect(host.commands.has("quebrado.a")).toBe(false);
    expect(host.status("bom")?.state).toBe("active");
    expect(errors).toEqual(["quebrado"]);
    await host.retry("quebrado");
    expect(errors).toEqual(["quebrado", "quebrado"]);
  });

  it("exige o id do plugin como prefixo em tudo o que ele registra", async () => {
    const { host } = setup();
    let error: unknown;
    await host.add(
      definePlugin({
        manifest: manifest("kanban"),
        activate(ctx) {
          try {
            ctx.registerCommand({ id: "outro.roubar", title: "x", run() {} });
          } catch (e) {
            error = e;
          }
          ctx.registerSetting({ id: "kanban.colunas", title: "Colunas", schema: { type: "number", default: 3 } });
          expect(() => ctx.settings.set("appearance.theme", "dark", "user")).toThrow();
          expect(ctx.settings.get("plugins.restrictedMode")).toBe(true);
        },
      }),
      { builtIn: true },
    );
    expect(String(error)).toMatch(/precisa começar com "kanban\."/);
    expect(host.status("kanban")?.state).toBe("active");
  });

  it("recusa versão da API incompatível e manifesto inválido sem tentar ativar", async () => {
    const { host } = setup();
    let ran = false;
    const activate = () => void (ran = true);
    await host.add(definePlugin({ manifest: manifest("futuro", "0.9.0"), activate }), { builtIn: true });
    await host.add(definePlugin({ manifest: { ...manifest("x"), id: "X!" }, activate }), { builtIn: true });
    expect(host.status("futuro")).toMatchObject({ state: "incompatible" });
    expect(host.status("X!")).toMatchObject({ state: "invalid" });
    expect(ran).toBe(false);
  });

  it("ferramentas de um tipo de documento viram comandos, disponíveis só com esse tipo ativo", async () => {
    const used: string[] = [];
    const instance: EditorInstance = { dispose() {} };
    const { host } = setup({ docType: "canvas", instance });
    const plugin = (ctx: PluginContext) =>
      void ctx.registerDocumentType({
        id: "canvas",
        title: "Canvas",
        icon: "layout",
        mount: () => instance,
        tools: [{ id: "rectangle", title: "Retângulo", icon: "square", key: "R", run: (ed) => void used.push(ed === instance ? "ok" : "?") }],
      });
    await host.add(definePlugin({ manifest: manifest("canvas"), activate: plugin }), { builtIn: true });
    const command = host.commands.get("canvas.tool.rectangle");
    expect(command?.category).toBe("Canvas");
    expect(await host.executeCommand("canvas.tool.rectangle")).toBe(true);
    expect(used).toEqual(["ok"]);
    await host.remove("canvas");
    expect(host.documentTypes.has("canvas")).toBe(false);
    expect(host.commands.has("canvas.tool.rectangle")).toBe(false);
  });

  it("erro dentro de um comando vira aviso, sem derrubar o app", async () => {
    const { host, notices, errors } = setup();
    await host.add(
      definePlugin({
        manifest: manifest("frágil".normalize("NFD").replace(/\p{M}/gu, "")),
        activate: (ctx) => void ctx.registerCommand({ id: "fragil.x", title: "Explodir", run: () => Promise.reject(new Error("x")) }),
      }),
      { builtIn: true },
    );
    expect(await host.executeCommand("fragil.x")).toBe(true);
    expect(notices).toEqual(['O comando "Explodir" falhou']);
    expect(errors).toEqual(["fragil"]);
    expect(await host.executeCommand("nao.existe")).toBe(false);
  });

  it("desativar roda onDispose e deactivate; dispose desliga tudo", async () => {
    const order: string[] = [];
    const { host, settings } = setup();
    await host.add(
      definePlugin({
        manifest: manifest("ciclo"),
        activate(ctx) {
          ctx.registerCommand({ id: "ciclo.a", title: "A", run() {} });
          ctx.onDispose(() => order.push("onDispose"));
        },
        deactivate: () => void order.push("deactivate"),
      }),
    );
    settings.set("plugins.restrictedMode", false, "user");
    settings.set("plugins.enabled", ["ciclo"], "space");
    await host.sync();
    expect(host.status("ciclo")?.state).toBe("active");
    await host.dispose();
    expect(order).toEqual(["onDispose", "deactivate"]);
    expect(host.commands.all()).toEqual([]);
    expect(settings.definition("plugins.enabled")).toBeUndefined();
  });

  it("mudar as configurações de plugins reativa sozinho", async () => {
    const { host, settings } = setup();
    await host.add(definePlugin({ manifest: manifest("auto"), activate() {} }));
    settings.set("plugins.restrictedMode", false, "user");
    settings.set("plugins.enabled", ["auto"], "space");
    await new Promise((r) => setTimeout(r, 10));
    expect(host.status("auto")?.state).toBe("active");
  });
});
