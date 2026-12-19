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
 * Cópia síncrona de segurança (ADR-025), como o `localStorage` do navegador.
 * Mesma forma do diário de recuperação dos documentos.
 */
export interface SettingsBackup {
  read(key: string): Uint8Array | null;
  write(key: string, data: Uint8Array): void;
  remove(key: string): void;
}

export interface SettingsFileOptions {
  /** Na web: guarda cada mudança na hora, antes da gravação assíncrona. */
  backup?: { readonly journal: SettingsBackup; readonly key: string };
}

/**
 * Liga uma camada das configurações a um arquivo JSON: lê ao abrir e grava a
 * cada mudança, sempre na ordem em que as mudanças aconteceram.
 *
 * Se o arquivo tiver erro de JSON, a camada abre vazia e nada é gravado por
 * cima dele: `error` diz o que corrigir. Mudanças feitas nesse meio tempo
 * valem na sessão, e `save` rejeita até o arquivo ser corrigido e relido com
 * `reload`. É o mesmo comportamento do VS Code.
 *
 * Com `backup`, cada mudança vai primeiro para a cópia síncrona e sai dela
 * quando chega ao arquivo. Se a página fechar no meio, a cópia vale na
 * próxima abertura.
 */
export class SettingsFile {
  private _error: string | null = null;
  private queue: Promise<void> = Promise.resolve();
  private stop: Unsubscribe | null = null;
  private pendingWrites = 0;
  /** Texto da gravação mais recente pedida; a cópia só sai quando ele chega ao arquivo. */
  private latest: string | null = null;

  private constructor(
    private readonly settings: Settings,
    readonly scope: SettingScope,
    private readonly store: SpaceStore,
    readonly path: string,
    private readonly backup: SettingsFileOptions["backup"] | null,
  ) {}

  static async open(
    settings: Settings,
    scope: SettingScope,
    store: SpaceStore,
    path: string,
    options: SettingsFileOptions = {},
  ): Promise<SettingsFile> {
    const file = new SettingsFile(settings, scope, store, path, options.backup ?? null);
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

  /** true enquanto há gravação pedida que ainda não terminou. */
  get pending(): boolean {
    return this.pendingWrites > 0;
  }

  /** Lê o arquivo de novo (ex.: depois de o usuário editá-lo à mão). */
  async reload(): Promise<void> {
    const bytes = await this.store.read(this.path);
    const parsed = parseSettingsJson(bytes ? new TextDecoder().decode(bytes) : "");
    if (!parsed.ok) {
      // Arquivo com erro: nada por cima dele, nem a cópia de segurança.
      this._error = parsed.error;
      this.settings.loadLayer(this.scope, {});
      return;
    }
    this._error = null;
    const saved = this.readBackup();
    if (saved) {
      // A cópia só existe enquanto uma gravação não terminou: ela é a mais recente.
      this.settings.loadLayer(this.scope, saved);
      void this.save().catch(() => undefined);
    } else {
      this.settings.loadLayer(this.scope, parsed.values);
    }
  }

  /** Grava a camada atual. Rejeita se o arquivo no disco tiver erro. */
  save(): Promise<void> {
    // O texto e a cópia de segurança são feitos agora, de forma síncrona.
    const text = serializeSettings(this.settings.layer(this.scope));
    if (this._error === null) this.writeBackup(text);
    this.latest = text;
    this.pendingWrites++;
    const run = async (): Promise<void> => {
      if (this._error !== null) {
        throw new SettingsError(`${this.path} tem um erro e não foi sobrescrito: ${this._error}`);
      }
      // Sempre o estado mais recente: gravações atrasadas não voltam no tempo.
      const current = this.latest ?? text;
      await this.store.write(this.path, new TextEncoder().encode(current));
      if (current === this.latest) this.removeBackup();
    };
    const next = this.queue.then(run, run).finally(() => this.pendingWrites--);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Espera as gravações pendentes terminarem. */
  idle(): Promise<void> {
    return this.queue;
  }

  /** Espera as gravações pendentes e para de acompanhar as mudanças. */
  async close(): Promise<void> {
    this.stop?.();
    this.stop = null;
    await this.queue;
  }

  private readBackup(): Record<string, unknown> | null {
    if (!this.backup) return null;
    try {
      const bytes = this.backup.journal.read(this.backup.key);
      if (!bytes) return null;
      const parsed = parseSettingsJson(new TextDecoder().decode(bytes));
      return parsed.ok ? parsed.values : null;
    } catch {
      return null;
    }
  }

  private writeBackup(text: string): void {
    try {
      this.backup?.journal.write(this.backup.key, new TextEncoder().encode(text));
    } catch {
      // Sem espaço na cópia: a gravação normal continua.
    }
  }

  private removeBackup(): void {
    try {
      this.backup?.journal.remove(this.backup.key);
    } catch {
      // ignora
    }
  }
}
