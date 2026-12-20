import { isLinkValue, readAs, type PropertyType, type PropertyValue } from "@morphea/core";
import type { ExportContext } from "@morphea/plugin-api";

/** Texto entre aspas duplas do YAML (o mesmo do JSON), só quando precisa. */
function scalar(text: string): string {
  const plain =
    text !== "" &&
    !/^[\s\-?:,[\]{}#&*!|>'"%@`]/.test(text) &&
    !/[:#]\s|\s$|:$/.test(text) &&
    !/^(true|false|yes|no|on|off|null|~|[-+]?[\d.]+(e[-+]?\d+)?)$/i.test(text) &&
    !/[\n\r\t]/.test(text);
  return plain ? text : JSON.stringify(text);
}

function key(name: string): string {
  return /^[\p{L}\p{N}_][\p{L}\p{N}_ -]*$/u.test(name) && !/\s$/.test(name) ? name : JSON.stringify(name);
}

/**
 * Propriedades como frontmatter YAML, no formato que o Obsidian lê: datas
 * AAAA-MM-DD, listas e tags em lista, links como "[[Nome]]". Valor que não é
 * do tipo atual sai como texto, sem perder nada. Vazio sem propriedades.
 */
export function frontmatter(
  properties: Readonly<Record<string, PropertyValue>> | undefined,
  types: ReadonlyMap<string, PropertyType>,
  context: ExportContext,
  /** Linhas do próprio documento antes das propriedades, já em YAML (ex.: a capa). */
  extra: readonly string[] = [],
): string {
  const entries = Object.entries(properties ?? {});
  if (entries.length === 0 && extra.length === 0) return "";
  const lines = ["---", ...extra];
  for (const [name, stored] of entries) {
    const type = types.get(name) ?? "text";
    const read = readAs(stored, type);
    const value = read.ok ? read.value : read.text;
    if (Array.isArray(value)) {
      lines.push(value.length === 0 ? `${key(name)}: []` : `${key(name)}:`);
      for (const item of value) lines.push(`  - ${scalar(item)}`);
    } else if (isLinkValue(value)) {
      const target = value.name === "" && !value.target ? "" : context.linkText(value);
      lines.push(`${key(name)}: ${target === "" ? '""' : JSON.stringify(`[[${target}]]`)}`);
    } else {
      const text = String(value);
      lines.push(`${key(name)}: ${type === "date" && read.ok && text !== "" ? text : text === "" ? '""' : scalar(text)}`);
    }
  }
  lines.push("---", "");
  return `${lines.join("\n")}\n`;
}
