/**
 * Esquema das configurações (Interface > Flexibilidade: "registro de
 * configurações com esquema, como no VS Code").
 *
 * Toda configuração, do núcleo ou de um plugin, é declarada com tipo, padrão e
 * onde pode ser definida. Nada de constantes espalhadas: a tela de
 * configurações e o arquivo JSON leem o mesmo registro.
 */

export type SettingScope = "user" | "space";

export type SettingSchema =
  | { type: "boolean"; default: boolean }
  | { type: "number"; default: number; min?: number; max?: number; integer?: boolean }
  | { type: "string"; default: string; maxLength?: number }
  | {
      type: "enum";
      default: string;
      options: readonly string[];
      /** Como cada opção aparece na tela de Configurações; sem rótulo, o próprio valor. */
      optionLabels?: Readonly<Record<string, string>>;
    }
  /** Cor hexadecimal: #rgb ou #rrggbb. */
  | { type: "color"; default: string }
  | { type: "string-list"; default: readonly string[]; maxItems?: number };

export interface SettingDefinition {
  /** "área.nome", ex.: "appearance.theme". Plugins usam o próprio id como área. */
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly schema: SettingSchema;
  /** Onde a configuração pode ser definida. Padrão: usuário e Space. */
  readonly scopes?: readonly SettingScope[];
  /**
   * Seção da tela de Configurações (ADR-039). Sem ela, vale a área do id:
   * "appearance" vai para Aparência, um plugin vai para Plugins.
   */
  readonly section?: string;
}

const ID = /^[a-z][a-zA-Z0-9-]*(\.[a-zA-Z0-9-]+)+$/;
const COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function isValidSettingId(id: string): boolean {
  return ID.test(id);
}

/** Motivo de o valor não servir, ou `null` se serve. */
export function validateSettingValue(schema: SettingSchema, value: unknown): string | null {
  switch (schema.type) {
    case "boolean":
      return typeof value === "boolean" ? null : "esperava verdadeiro ou falso";
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) return "esperava um número";
      if (schema.integer && !Number.isInteger(value)) return "esperava um número inteiro";
      if (schema.min !== undefined && value < schema.min) return `mínimo ${schema.min}`;
      if (schema.max !== undefined && value > schema.max) return `máximo ${schema.max}`;
      return null;
    case "string":
      if (typeof value !== "string") return "esperava um texto";
      if (schema.maxLength !== undefined && value.length > schema.maxLength) {
        return `no máximo ${schema.maxLength} caracteres`;
      }
      return null;
    case "enum":
      return typeof value === "string" && schema.options.includes(value)
        ? null
        : `esperava um de: ${schema.options.join(", ")}`;
    case "color":
      return typeof value === "string" && COLOR.test(value) ? null : "esperava uma cor como #7c5cff";
    case "string-list":
      if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) return "esperava uma lista de textos";
      if (schema.maxItems !== undefined && value.length > schema.maxItems) return `no máximo ${schema.maxItems} itens`;
      return null;
  }
}
