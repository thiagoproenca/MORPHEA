import { parseVersion } from "./version";

/** O que um plugin pode pedir além do Space ativo (ADR-016). Mostrado na instalação. */
export type PluginPermission = "network" | "files-outside-space";

export interface PluginManifest {
  /** Identificador estável e prefixo de tudo o que o plugin registra: "kanban", "ana-tarefas". */
  readonly id: string;
  readonly name: string;
  readonly version: string;
  /** Versão mínima da API de plugins que o plugin usa. */
  readonly minApiVersion: string;
  readonly description?: string;
  readonly author?: string;
  readonly permissions?: readonly PluginPermission[];
}

const PLUGIN_ID = /^[a-z][a-z0-9-]{1,63}$/;
const PERMISSIONS: ReadonlySet<string> = new Set<PluginPermission>(["network", "files-outside-space"]);
/** Ids que o núcleo usa como prefixo das próprias configurações e comandos. */
const RESERVED = new Set(["app", "appearance", "editor", "core", "plugins", "space", "workbench", "keybindings"]);

export function isValidPluginId(id: string): boolean {
  return PLUGIN_ID.test(id) && !RESERVED.has(id);
}

/** Problemas do manifesto; vazio quando está tudo certo. */
export function checkManifest(data: unknown): string[] {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return ["o manifesto precisa ser um objeto"];
  const m = data as Record<string, unknown>;
  const problems: string[] = [];
  if (typeof m.id !== "string" || !isValidPluginId(m.id)) {
    problems.push("id: minúsculas, números e hífen, começando por letra, e não pode ser um nome do núcleo");
  }
  if (typeof m.name !== "string" || m.name.trim() === "" || m.name.length > 80) problems.push("name obrigatório (até 80)");
  if (typeof m.version !== "string" || !parseVersion(m.version)) problems.push("version deve ser como 1.0.0");
  if (typeof m.minApiVersion !== "string" || !parseVersion(m.minApiVersion)) {
    problems.push("minApiVersion deve ser como 0.1.0");
  }
  if (m.permissions !== undefined) {
    if (!Array.isArray(m.permissions) || m.permissions.some((p) => typeof p !== "string" || !PERMISSIONS.has(p))) {
      problems.push('permissions só aceita "network" e "files-outside-space"');
    }
  }
  return problems;
}

/** true se o id pertence ao plugin: igual ao id dele ou começando por "<id>.". */
export function ownsId(pluginId: string, id: string): boolean {
  return id === pluginId || id.startsWith(`${pluginId}.`);
}
