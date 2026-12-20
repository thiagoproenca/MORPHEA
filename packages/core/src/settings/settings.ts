import { EventBus, type Unsubscribe } from "../events";
import {
  isValidSettingId,
  validateSettingValue,
  type SettingDefinition,
  type SettingScope,
} from "./schema";

export type SettingSource = "default" | SettingScope;

export interface SettingInspection {
  readonly id: string;
  readonly default: unknown;
  readonly user: unknown;
  readonly space: unknown;
  /** Valor em vigor: Space, senão usuário, senão padrão. */
  readonly value: unknown;
  readonly source: SettingSource;
}

/** Valor guardado que foi ignorado por não seguir o esquema. */
export interface SettingProblem {
  readonly id: string;
  readonly scope: SettingScope;
  readonly reason: string;
}

export interface SettingsEvents extends Record<string, unknown> {
  /** Valores em vigor que mudaram. */
  "settings.changed": { ids: string[] };
  /** Uma camada foi alterada e precisa ser gravada. */
  "settings.layerChanged": { scope: SettingScope };
}

export class SettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SettingsError";
  }
}

/** Valores de uma camada, como ficam no JSON: `{ "appearance.theme": "dark" }`. */
export type SettingsLayer = Readonly<Record<string, unknown>>;

const SCOPES: readonly SettingScope[] = ["user", "space"];

/**
 * Configurações em camadas: padrão < usuário < Space
 * (Interface > Flexibilidade da interface).
 *
 * Regras:
 * - Valor guardado fora do esquema (JSON editado à mão) é ignorado e aparece em
 *   `problems()`; o padrão vale no lugar. Nunca derruba o app.
 * - Valor de configuração desconhecida (plugin desativado ou ainda não
 *   carregado) é preservado: some da tela, mas não do arquivo. Quando o plugin
 *   voltar, o valor dele continua lá.
 * - `set` com valor inválido lança erro: aí o erro é de quem chamou.
 */
export class Settings {
  readonly events = new EventBus<SettingsEvents>();
  private readonly definitions = new Map<string, SettingDefinition>();
  private readonly layers: Record<SettingScope, Map<string, unknown>> = { user: new Map(), space: new Map() };

  /** Registra uma configuração. Devolve uma função que a remove (plugin desativado). */
  register(definition: SettingDefinition): Unsubscribe {
    if (!isValidSettingId(definition.id)) {
      throw new SettingsError(`ID de configuração inválido: ${definition.id}`);
    }
    if (this.definitions.has(definition.id)) {
      throw new SettingsError(`Configuração já registrada: ${definition.id}`);
    }
    const problem = validateSettingValue(definition.schema, definition.schema.default);
    if (problem) throw new SettingsError(`Padrão inválido em ${definition.id}: ${problem}`);
    const before = this.effective(definition.id);
    this.definitions.set(definition.id, definition);
    this.notifyIfChanged([definition.id], [before]);
    return () => {
      if (this.definitions.get(definition.id) !== definition) return;
      const prev = this.effective(definition.id);
      this.definitions.delete(definition.id);
      this.notifyIfChanged([definition.id], [prev]);
    };
  }

  definition(id: string): SettingDefinition | undefined {
    return this.definitions.get(id);
  }

  /** Todas as configurações registradas, por id. */
  all(): SettingDefinition[] {
    return [...this.definitions.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  /** Valor em vigor. Lança erro se a configuração não estiver registrada. */
  get<T = unknown>(id: string): T {
    const definition = this.require(id);
    return this.resolve(definition).value as T;
  }

  inspect(id: string): SettingInspection {
    const definition = this.require(id);
    const resolved = this.resolve(definition);
    return {
      id,
      default: definition.schema.default,
      user: this.validStored(definition, "user"),
      space: this.validStored(definition, "space"),
      value: resolved.value,
      source: resolved.source,
    };
  }

  set(id: string, value: unknown, scope: SettingScope): void {
    const definition = this.require(id);
    if (!allowedScopes(definition).includes(scope)) {
      throw new SettingsError(`${id} não pode ser definida no escopo "${scope}"`);
    }
    const problem = validateSettingValue(definition.schema, value);
    if (problem) throw new SettingsError(`Valor inválido para ${id}: ${problem}`);
    const before = this.effective(id);
    this.layers[scope].set(id, clone(value));
    this.events.emit("settings.layerChanged", { scope });
    this.notifyIfChanged([id], [before]);
  }

  /** Remove o valor da camada; vale o da camada de baixo. */
  reset(id: string, scope: SettingScope): void {
    if (!this.layers[scope].has(id)) return;
    const before = this.effective(id);
    this.layers[scope].delete(id);
    this.events.emit("settings.layerChanged", { scope });
    this.notifyIfChanged([id], [before]);
  }

  /** true se a camada tem um valor (válido ou não) para a configuração. */
  has(id: string, scope: SettingScope): boolean {
    return this.layers[scope].has(id);
  }

  /** Troca a camada inteira (ao abrir um Space ou ler o arquivo de novo). Não marca para gravar. */
  loadLayer(scope: SettingScope, values: SettingsLayer): void {
    const ids = new Set([...this.layers[scope].keys(), ...Object.keys(values)]);
    const before = [...ids].map((id) => this.effective(id));
    this.layers[scope] = new Map(Object.entries(values).map(([k, v]) => [k, clone(v)]));
    this.notifyIfChanged([...ids], before);
  }

  /** Camada como deve ser gravada, preservando valores de configurações desconhecidas. */
  layer(scope: SettingScope): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const id of [...this.layers[scope].keys()].sort()) out[id] = clone(this.layers[scope].get(id));
    return out;
  }

  /**
   * Troca a camada pelo que a pessoa escreveu no JSON (ADR-039) e marca para
   * gravar. Nada muda se algum valor não servir: os problemas voltam para
   * serem mostrados. Ids desconhecidos (plugin desativado) ficam como estão.
   */
  applyLayer(scope: SettingScope, values: SettingsLayer): SettingProblem[] {
    const problems: SettingProblem[] = [];
    for (const [id, value] of Object.entries(values)) {
      const definition = this.definitions.get(id);
      if (!definition) continue;
      if (!allowedScopes(definition).includes(scope)) {
        problems.push({ id, scope, reason: `não pode ser definida no escopo "${scope}"` });
        continue;
      }
      const reason = validateSettingValue(definition.schema, value);
      if (reason) problems.push({ id, scope, reason });
    }
    if (problems.length > 0) return problems;
    this.loadLayer(scope, values);
    this.events.emit("settings.layerChanged", { scope });
    return [];
  }

  /** Valores guardados que estão sendo ignorados por não seguirem o esquema. */
  problems(): SettingProblem[] {
    const out: SettingProblem[] = [];
    for (const scope of SCOPES) {
      for (const [id, value] of this.layers[scope]) {
        const definition = this.definitions.get(id);
        if (!definition) continue;
        if (!allowedScopes(definition).includes(scope)) {
          out.push({ id, scope, reason: `não pode ser definida no escopo "${scope}"` });
          continue;
        }
        const reason = validateSettingValue(definition.schema, value);
        if (reason) out.push({ id, scope, reason });
      }
    }
    return out;
  }

  /** Avisa quando qualquer uma das configurações muda de valor em vigor. */
  watch(ids: readonly string[], listener: () => void): Unsubscribe {
    const wanted = new Set(ids);
    return this.events.on("settings.changed", ({ ids: changed }) => {
      if (changed.some((id) => wanted.has(id))) listener();
    });
  }

  private require(id: string): SettingDefinition {
    const definition = this.definitions.get(id);
    if (!definition) throw new SettingsError(`Configuração não registrada: ${id}`);
    return definition;
  }

  private validStored(definition: SettingDefinition, scope: SettingScope): unknown {
    if (!allowedScopes(definition).includes(scope)) return undefined;
    const layer = this.layers[scope];
    if (!layer.has(definition.id)) return undefined;
    const value = layer.get(definition.id);
    return validateSettingValue(definition.schema, value) === null ? clone(value) : undefined;
  }

  private resolve(definition: SettingDefinition): { value: unknown; source: SettingSource } {
    for (const scope of ["space", "user"] as const) {
      const value = this.validStored(definition, scope);
      if (value !== undefined) return { value, source: scope };
    }
    return { value: clone(definition.schema.default), source: "default" };
  }

  /** Valor em vigor como JSON, ou undefined se não registrada; para comparar antes e depois. */
  private effective(id: string): string | undefined {
    const definition = this.definitions.get(id);
    return definition ? JSON.stringify(this.resolve(definition).value) : undefined;
  }

  private notifyIfChanged(ids: string[], before: (string | undefined)[]): void {
    const changed = ids.filter((id, i) => this.effective(id) !== before[i]);
    if (changed.length > 0) this.events.emit("settings.changed", { ids: changed });
  }
}

function allowedScopes(definition: SettingDefinition): readonly SettingScope[] {
  return definition.scopes ?? SCOPES;
}

function clone<T>(value: T): T {
  return Array.isArray(value) ? (value.slice() as T) : value;
}
