import { EventBus, type SettingDefinition, type Settings, type SettingScope, type Unsubscribe } from "@morphea/core";
import type {
  CommandDefinition,
  Disposable,
  DocumentTypeDefinition,
  ViewDefinition,
  Workspace,
} from "./contributions";
import { KeybindingTable } from "./keybindings";
import { checkManifest, ownsId, type PluginManifest } from "./manifest";
import { Registry, RegistryError } from "./registry";
import { isApiCompatible, PLUGIN_API_VERSION } from "./version";

/** O que um plugin exporta. */
export interface PluginDefinition {
  readonly manifest: PluginManifest;
  /** Registra tudo pelo contexto. O que foi registrado sai sozinho ao desativar. */
  activate(context: PluginContext): void | Promise<void>;
  /** Limpeza extra, além do que o contexto já desfaz. */
  deactivate?(): void | Promise<void>;
}

/** Ajuda de tipos para escrever um plugin. */
export function definePlugin(plugin: PluginDefinition): PluginDefinition {
  return plugin;
}

export interface PluginContext {
  readonly manifest: PluginManifest;
  readonly workspace: Workspace;
  registerCommand(command: CommandDefinition): Disposable;
  registerView(view: ViewDefinition): Disposable;
  registerDocumentType(type: DocumentTypeDefinition): Disposable;
  registerSetting(setting: SettingDefinition): Disposable;
  /** Lê qualquer configuração; grava só as do próprio plugin. */
  readonly settings: {
    get<T = unknown>(id: string): T;
    set(id: string, value: unknown, scope: SettingScope): void;
    watch(ids: readonly string[], listener: () => void): Disposable;
  };
  /** Roda ao desativar, depois de desfazer os registros. */
  onDispose(fn: () => void): void;
}

export type PluginState =
  /** Instalado, mas não ativo neste Space ou bloqueado pelo modo restrito. */
  | "inactive"
  | "active"
  /** `activate` lançou erro; nada do plugin ficou registrado. */
  | "failed"
  /** Pede uma versão da API que este app não oferece. */
  | "incompatible"
  /** Manifesto inválido. */
  | "invalid";

export interface PluginStatus {
  readonly manifest: PluginManifest;
  readonly builtIn: boolean;
  readonly state: PluginState;
  readonly problems: readonly string[];
  readonly error?: unknown;
}

export interface PluginHostEvents extends Record<string, unknown> {
  "plugins.changed": { id: string; state: PluginState };
}

/** Configurações do próprio host. */
export const PLUGIN_SETTINGS: readonly SettingDefinition[] = [
  {
    id: "plugins.restrictedMode",
    title: "Modo restrito",
    description: "Ligado, plugins da comunidade não rodam. Os do MORPHÈA rodam sempre.",
    schema: { type: "boolean", default: true },
    scopes: ["user"],
  },
  {
    id: "plugins.enabled",
    title: "Plugins ativos neste Space",
    description: "Plugins da comunidade instalados que este Space usa.",
    schema: { type: "string-list", default: [], maxItems: 500 },
    scopes: ["space"],
  },
];

interface Entry {
  readonly plugin: PluginDefinition;
  readonly builtIn: boolean;
  state: PluginState;
  problems: string[];
  error?: unknown;
  disposers: (() => void)[];
}

export interface PluginHostOptions {
  settings: Settings;
  workspace: Workspace;
  /** Erros de plugins (ativação, comandos). Padrão: console.error. */
  onError?: (pluginId: string, error: unknown) => void;
}

/**
 * Carrega, ativa e desativa plugins, e guarda o que eles registram.
 *
 * Regras (ADR-015, ADR-016):
 * - Plugins do MORPHÈA (`builtIn`) rodam sempre; os da comunidade só com o
 *   modo restrito desligado e o plugin ativo no Space (`plugins.enabled`).
 * - Tudo o que um plugin registra usa o id dele como prefixo: "today.insert".
 * - Um plugin que falha ao ativar não derruba os outros e não deixa nada registrado.
 * - Cada ferramenta de um tipo de documento vira também um comando.
 */
export class PluginHost {
  readonly commands = new Registry<CommandDefinition>("Comando");
  readonly views = new Registry<ViewDefinition>("Vista");
  readonly documentTypes = new Registry<DocumentTypeDefinition>("Tipo de documento");
  readonly events = new EventBus<PluginHostEvents>();
  private readonly entries = new Map<string, Entry>();
  private readonly settings: Settings;
  private readonly workspace: Workspace;
  private readonly onError: (pluginId: string, error: unknown) => void;
  private queue: Promise<void> = Promise.resolve();
  private readonly stops: Unsubscribe[] = [];

  constructor(options: PluginHostOptions) {
    this.settings = options.settings;
    this.workspace = options.workspace;
    this.onError = options.onError ?? ((id, e) => console.error(`[plugin ${id}]`, e));
    for (const setting of PLUGIN_SETTINGS) this.stops.push(this.settings.register(setting));
    this.stops.push(
      this.settings.watch(["plugins.restrictedMode", "plugins.enabled"], () => void this.sync()),
    );
  }

  /** Torna um plugin conhecido (instalado). Ativa-o em seguida, se as regras deixarem. */
  add(plugin: PluginDefinition, options: { builtIn?: boolean } = {}): Promise<void> {
    const id = String((plugin.manifest as { id?: unknown }).id);
    if (this.entries.has(id)) throw new RegistryError(`Plugin já instalado: ${id}`);
    const problems = checkManifest(plugin.manifest);
    let state: PluginState = "inactive";
    if (problems.length > 0) state = "invalid";
    else if (!isApiCompatible(plugin.manifest.minApiVersion)) {
      state = "incompatible";
      problems.push(`pede a API ${plugin.manifest.minApiVersion}; este app tem a ${PLUGIN_API_VERSION}`);
    }
    this.entries.set(id, { plugin, builtIn: options.builtIn ?? false, state, problems, disposers: [] });
    return this.sync();
  }

  /** Desativa e esquece o plugin. */
  remove(id: string): Promise<void> {
    return this.enqueue(async () => {
      const entry = this.entries.get(id);
      if (!entry) return;
      if (entry.state === "active") await this.deactivate(id, entry);
      this.entries.delete(id);
    });
  }

  /** Tenta ativar de novo um plugin que falhou (botão "Tentar de novo"). */
  retry(id: string): Promise<void> {
    const entry = this.entries.get(id);
    if (entry?.state === "failed") entry.state = "inactive";
    return this.sync();
  }

  status(id: string): PluginStatus | undefined {
    const e = this.entries.get(id);
    if (!e) return undefined;
    const status = { manifest: e.plugin.manifest, builtIn: e.builtIn, state: e.state, problems: e.problems };
    return e.error === undefined ? status : { ...status, error: e.error };
  }

  list(): PluginStatus[] {
    return [...this.entries.keys()].sort().map((id) => this.status(id) as PluginStatus);
  }

  /** Ativa e desativa conforme as regras e as configurações atuais. */
  sync(): Promise<void> {
    return this.enqueue(async () => {
      for (const [id, entry] of this.entries) {
        const should = this.shouldRun(id, entry);
        if (should && entry.state === "inactive") await this.activate(id, entry);
        else if (!should && entry.state === "active") await this.deactivate(id, entry);
        // Plugin que falhou fica parado até `retry`, para não repetir o erro a cada mudança.
        else if (!should && entry.state === "failed") entry.state = "inactive";
      }
    });
  }

  /**
   * Executa um comando. Devolve false se ele não existe ou não está disponível.
   * Erro no comando vira aviso na interface, sem derrubar nada.
   */
  async executeCommand(id: string, args?: unknown): Promise<boolean> {
    const command = this.commands.get(id);
    if (!command || !this.isCommandEnabled(command)) return false;
    try {
      await command.run(this.workspace, args);
    } catch (error) {
      this.onError(id.split(".")[0] ?? id, error);
      this.workspace.notify(`O comando "${command.title}" falhou`, "error");
    }
    return true;
  }

  isCommandEnabled(command: CommandDefinition): boolean {
    try {
      return command.isEnabled ? command.isEnabled(this.workspace) : true;
    } catch {
      return false;
    }
  }

  /** Tabela de atalhos com os comandos atuais e as escolhas do usuário. */
  keybindings(overrides: Readonly<Record<string, string | null>> = {}): KeybindingTable {
    return new KeybindingTable(this.commands.all(), overrides);
  }

  /** Desativa tudo e solta as configurações do host. */
  async dispose(): Promise<void> {
    await this.enqueue(async () => {
      for (const [id, entry] of this.entries) if (entry.state === "active") await this.deactivate(id, entry);
    });
    for (const stop of this.stops.splice(0)) stop();
  }

  private shouldRun(id: string, entry: Entry): boolean {
    if (entry.state === "invalid" || entry.state === "incompatible") return false;
    if (entry.builtIn) return true;
    if (this.settings.get<boolean>("plugins.restrictedMode")) return false;
    return this.settings.get<string[]>("plugins.enabled").includes(id);
  }

  private async activate(id: string, entry: Entry): Promise<void> {
    entry.disposers = [];
    delete entry.error;
    try {
      await entry.plugin.activate(this.contextFor(id, entry));
      entry.state = "active";
    } catch (error) {
      this.runDisposers(id, entry);
      entry.state = "failed";
      entry.error = error;
      this.onError(id, error);
    }
    this.events.emit("plugins.changed", { id, state: entry.state });
  }

  private async deactivate(id: string, entry: Entry): Promise<void> {
    this.runDisposers(id, entry);
    try {
      await entry.plugin.deactivate?.();
    } catch (error) {
      this.onError(id, error);
    }
    entry.state = "inactive";
    this.events.emit("plugins.changed", { id, state: entry.state });
  }

  private runDisposers(id: string, entry: Entry): void {
    for (const dispose of entry.disposers.splice(0).reverse()) {
      try {
        dispose();
      } catch (error) {
        this.onError(id, error);
      }
    }
  }

  private contextFor(pluginId: string, entry: Entry): PluginContext {
    const track = (stop: () => void): Disposable => {
      let done = false;
      const dispose = () => {
        if (done) return;
        done = true;
        stop();
      };
      entry.disposers.push(dispose);
      return { dispose };
    };
    const own = (kind: string, id: string) => {
      if (!ownsId(pluginId, id)) {
        throw new RegistryError(`${kind} "${id}" precisa começar com "${pluginId}."`);
      }
    };
    const settings = this.settings;
    return {
      manifest: entry.plugin.manifest,
      workspace: this.workspace,
      registerCommand: (command) => {
        own("Comando", command.id);
        return track(this.commands.register(command));
      },
      registerView: (view) => {
        own("Vista", view.id);
        return track(this.views.register(view));
      },
      registerDocumentType: (type) => {
        own("Tipo de documento", type.id);
        const stops = [this.documentTypes.register(type)];
        try {
          for (const tool of type.tools ?? []) stops.push(this.commands.register(this.toolCommand(type, tool)));
        } catch (error) {
          stops.reverse().forEach((stop) => stop());
          throw error;
        }
        return track(() => stops.reverse().forEach((stop) => stop()));
      },
      registerSetting: (setting) => {
        own("Configuração", setting.id);
        return track(settings.register(setting));
      },
      settings: {
        get: <T>(id: string) => settings.get<T>(id),
        set: (id, value, scope) => {
          own("Configuração", id);
          settings.set(id, value, scope);
        },
        watch: (ids, listener) => track(settings.watch(ids, listener)),
      },
      onDispose: (fn) => {
        entry.disposers.push(fn);
      },
    };
  }

  private toolCommand(
    type: DocumentTypeDefinition,
    tool: NonNullable<DocumentTypeDefinition["tools"]>[number],
  ): CommandDefinition {
    const active = (workspace: Workspace) => {
      const editor = workspace.activeEditor();
      return editor && editor.docType === type.id ? editor : undefined;
    };
    return {
      id: `${type.id}.tool.${tool.id}`,
      title: tool.title,
      category: type.title,
      icon: tool.icon,
      isEnabled: (workspace) => active(workspace) !== undefined,
      run: (workspace) => {
        const editor = active(workspace);
        if (editor) tool.run(editor.instance);
      },
    };
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const next = this.queue.then(task, task);
    this.queue = next.catch(() => undefined);
    return next;
  }
}
