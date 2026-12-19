import { describe, expect, it } from "vitest";
import { Settings } from "../src/settings/settings";
import { parseSettingsJson, SettingsFile, SPACE_SETTINGS_PATH } from "../src/settings/settings-file";
import { MemorySpaceStore } from "../src/storage/memory-space-store";

const text = (b: Uint8Array | null) => (b ? new TextDecoder().decode(b) : null);
const encode = (s: string) => new TextEncoder().encode(s);

function make(): Settings {
  const s = new Settings();
  s.register({ id: "appearance.theme", title: "Tema", schema: { type: "enum", default: "system", options: ["system", "light", "dark"] } });
  return s;
}

describe("parseSettingsJson", () => {
  it("aceita objeto e arquivo vazio; recusa JSON inválido e não-objeto", () => {
    expect(parseSettingsJson("")).toEqual({ ok: true, values: {} });
    expect(parseSettingsJson('{"a.b": 1}')).toEqual({ ok: true, values: { "a.b": 1 } });
    expect(parseSettingsJson("{a:1}").ok).toBe(false);
    expect(parseSettingsJson("[1]").ok).toBe(false);
  });
});

describe("SettingsFile", () => {
  it("lê o arquivo ao abrir e grava a cada mudança da sua camada", async () => {
    const store = new MemorySpaceStore();
    await store.write(SPACE_SETTINGS_PATH, encode('{ "appearance.theme": "dark" }'));
    const s = make();
    const file = await SettingsFile.open(s, "space", store, SPACE_SETTINGS_PATH);
    expect(s.get("appearance.theme")).toBe("dark");
    s.set("appearance.theme", "light", "space");
    s.set("appearance.theme", "dark", "user"); // outra camada: não grava aqui
    await file.close();
    expect(JSON.parse(text(await store.read(SPACE_SETTINGS_PATH)) as string)).toEqual({ "appearance.theme": "light" });
  });

  it("arquivo com erro abre vazio, informa o erro e nunca é sobrescrito", async () => {
    const store = new MemorySpaceStore();
    const broken = '{ "appearance.theme": "dark", }';
    await store.write(SPACE_SETTINGS_PATH, encode(broken));
    const s = make();
    const file = await SettingsFile.open(s, "space", store, SPACE_SETTINGS_PATH);
    expect(file.error).toMatch(/JSON inválido/);
    s.set("appearance.theme", "light", "space");
    expect(s.get("appearance.theme")).toBe("light");
    await expect(file.save()).rejects.toThrow(/não foi sobrescrito/);
    await file.close();
    expect(text(await store.read(SPACE_SETTINGS_PATH))).toBe(broken);

    // Usuário corrige o arquivo e o app relê.
    await store.write(SPACE_SETTINGS_PATH, encode('{ "appearance.theme": "dark" }'));
    await file.reload();
    expect(file.error).toBeNull();
    expect(s.get("appearance.theme")).toBe("dark");
  });

  it("a última gravação é sempre o estado mais recente, mesmo com gravações lentas", async () => {
    const writes: string[] = [];
    class Slow extends MemorySpaceStore {
      override async write(path: string, data: Uint8Array): Promise<void> {
        await new Promise((r) => setTimeout(r, writes.length === 0 ? 20 : 0));
        writes.push(new TextDecoder().decode(data));
        await super.write(path, data);
      }
    }
    const store = new Slow();
    const s = make();
    const file = await SettingsFile.open(s, "user", store, "settings.json");
    s.set("appearance.theme", "dark", "user");
    s.set("appearance.theme", "light", "user");
    await file.close();
    expect(JSON.parse(writes.at(-1) as string)["appearance.theme"]).toBe("light");
    expect(JSON.parse(text(await store.read("settings.json")) as string)["appearance.theme"]).toBe("light");
  });
});

describe("SettingsFile com cópia de segurança", () => {
  class MemoryBackup {
    readonly data = new Map<string, Uint8Array>();
    read = (k: string) => this.data.get(k) ?? null;
    write = (k: string, v: Uint8Array) => void this.data.set(k, v);
    remove = (k: string) => void this.data.delete(k);
  }
  /** Gravações seguram até o teste liberar; "fechar a página" é não liberar nunca. */
  class HeldStore extends MemorySpaceStore {
    hold = true;
    override async write(path: string, data: Uint8Array): Promise<void> {
      while (this.hold) await new Promise((r) => setTimeout(r, 5));
      await super.write(path, data);
    }
  }

  it("a mudança vai para a cópia na hora e sai dela quando chega ao arquivo", async () => {
    const store = new HeldStore();
    const journal = new MemoryBackup();
    const s = make();
    const file = await SettingsFile.open(s, "user", store, "settings.json", { backup: { journal, key: "user" } });
    s.set("appearance.theme", "dark", "user");
    expect(file.pending).toBe(true);
    expect(JSON.parse(new TextDecoder().decode(journal.read("user") as Uint8Array))).toEqual({ "appearance.theme": "dark" });
    store.hold = false;
    await file.idle();
    expect(file.pending).toBe(false);
    expect(journal.data.size).toBe(0);
  });

  it("se a página fecha antes de gravar, a cópia vale na próxima abertura e vai para o arquivo", async () => {
    const store = new HeldStore();
    const journal = new MemoryBackup();
    const s = make();
    await SettingsFile.open(s, "user", store, "settings.json", { backup: { journal, key: "user" } });
    s.set("appearance.theme", "dark", "user"); // a gravação nunca termina: a página fechou

    store.hold = false;
    const next = make();
    const file = await SettingsFile.open(next, "user", store, "settings.json", { backup: { journal, key: "user" } });
    expect(next.get("appearance.theme")).toBe("dark");
    await file.idle();
    expect(text(await store.read("settings.json"))).toContain('"dark"');
    expect(journal.data.size).toBe(0);
  });

  it("arquivo com erro de JSON não é sobrescrito nem pela cópia", async () => {
    const store = new MemorySpaceStore();
    const journal = new MemoryBackup();
    const broken = "{ quebrado";
    await store.write("settings.json", encode(broken));
    journal.write("user", encode('{ "appearance.theme": "dark" }'));
    const s = make();
    const file = await SettingsFile.open(s, "user", store, "settings.json", { backup: { journal, key: "user" } });
    expect(file.error).not.toBeNull();
    expect(s.get("appearance.theme")).toBe("system");
    expect(text(await store.read("settings.json"))).toBe(broken);
  });
});
