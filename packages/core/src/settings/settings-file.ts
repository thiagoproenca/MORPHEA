import type { Unsubscribe } from "../events";
import type { SpaceStore } from "../storage/space-store";
import { SettingsError, type Settings } from "./settings";
import type { SettingScope } from "./schema";

/** Configurações do Space, dentro da pasta dele (como o `.obsidian/` de um cofre). */
export const SPACE_SETTINGS_PATH = ".morphea/settings.json";
/** Configurações do usuário, na pasta de configurações do app. */
export const USER_SETTINGS_PATH = "settings.json";

export type ParsedSettings = { ok: true; values: Record<string, unknown> } | { ok: false; error: string };

export function parseSettingsJson(text: string): ParsedSettings {
  if (text.trim() === "") return { ok: true, values: {} };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: `JSON inválido: ${(error as Error).message}` };
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return { ok: false, error: "O arquivo precisa ser um objeto JSON: { \"id\": valor }" };
  }
  return { ok: true, values: data as Record<string, unknown> };
}

export function serializeSettings(values: Record<string, unknown>): string {
  return `${JSON.stringify(values, null, 2)}\n`;
}

/**
 * Liga uma camada das configurações a um arquivo JSON: lê ao abrir e grava a
 * cada mudança, sempre na ordem em que as mudanças aconteceram.
 *
 * Se o arquivo tiver erro de JSON, a camada abre vazia e nada é gravado por
 * cima dele: `error` diz o que corrigir. Mudanças feitas nesse meio tempo
 * valem na sessão, e `save` rejeita até o arquivo ser corrigido e relido com
 * `reload`. É o mesmo comportamento do VS Code.
 */
export class SettingsFile {
  private _error: string | null = null;
  private queue: Promise<void> = Promise.resolve();
  private stop: Unsubscribe | null = null;

  private constructor(
    private readonly settings: Settings,
    readonly scope: SettingScope,
    private readonly store: SpaceStore,
    readonly path: string,
  ) {}

  static async open(settings: Settings, scope: SettingScope, store: SpaceStore, path: string): Promise<SettingsFile> {
    const file = new SettingsFile(settings, scope, store, path);
    await file.reload();
    file.stop = settings.events.on("settings.layerChanged", ({ scope: changed }) => {
      if (changed === scope) void file.save().catch(() => undefined);
    });
    return file;
  }

  /** Erro de leitura do arquivo, enquanto ele não for corrigido. */
  get error(): string | null {
    return this._error;
  }

  /** Lê o arquivo de novo (ex.: depois de o usuário editá-lo à mão). */
  async reload(): Promise<void> {
    const bytes = await this.store.read(this.path);
    const parsed = parseSettingsJson(bytes ? new TextDecoder().decode(bytes) : "");
    if (parsed.ok) {
      this._error = null;
      this.settings.loadLayer(this.scope, parsed.values);
    } else {
      this._error = parsed.error;
      this.settings.loadLayer(this.scope, {});
    }
  }

  /** Grava a camada atual. Rejeita se o arquivo no disco tiver erro. */
  save(): Promise<void> {
    const run = async (): Promise<void> => {
      if (this._error !== null) {
        throw new SettingsError(`${this.path} tem um erro e não foi sobrescrito: ${this._error}`);
      }
      const text = serializeSettings(this.settings.layer(this.scope));
      await this.store.write(this.path, new TextEncoder().encode(text));
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Espera as gravações pendentes e para de acompanhar as mudanças. */
  async close(): Promise<void> {
    this.stop?.();
    this.stop = null;
    await this.queue;
  }
}
