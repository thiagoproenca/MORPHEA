/**
 * Propriedades (Metadados, ADR-030): campos tipados de qualquer item da
 * árvore. O tipo de cada nome vale para o Space inteiro: "prazo" é uma data
 * em todos os documentos, e é isso que permite filtrar e comparar depois.
 */

export type PropertyType = "text" | "date" | "list" | "tags" | "link";

/** Link para um documento do Space, com as mesmas regras do `[[` (ADR-028). */
export interface LinkValue {
  readonly target?: string;
  readonly name: string;
}

/**
 * Valor guardado. Texto e data são strings (data em AAAA-MM-DD); lista e
 * tags são listas de strings; link é um `LinkValue`. Só JSON simples, para
 * gravar em qualquer armazenamento e exportar como frontmatter.
 */
export type PropertyValue = string | readonly string[] | LinkValue;

export const PROPERTY_TYPES: readonly { readonly type: PropertyType; readonly label: string }[] = [
  { type: "text", label: "Texto" },
  { type: "date", label: "Data" },
  { type: "list", label: "Lista" },
  { type: "tags", label: "Tags" },
  { type: "link", label: "Link" },
];

export const MAX_PROPERTY_NAME_LENGTH = 80;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isLinkValue(value: unknown): value is LinkValue {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as LinkValue).name === "string" &&
    ((value as LinkValue).target === undefined || typeof (value as LinkValue).target === "string")
  );
}

/** Valor que pode ser guardado (JSON do formato certo). */
export function isPropertyValue(value: unknown): value is PropertyValue {
  if (typeof value === "string") return true;
  if (Array.isArray(value)) return value.every((v) => typeof v === "string");
  return isLinkValue(value);
}

/** Data válida no calendário, em AAAA-MM-DD. */
export function isIsoDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Tipo que um valor sugere, quando a propriedade ainda não tem tipo. */
export function typeOfValue(value: PropertyValue): PropertyType {
  if (typeof value === "string") return isIsoDate(value) ? "date" : "text";
  if (Array.isArray(value)) return "list";
  return "link";
}

export type ReadValue =
  | { readonly ok: true; readonly value: PropertyValue }
  | { readonly ok: false; readonly raw: PropertyValue; readonly text: string };

function asText(value: PropertyValue): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.join(", ");
  return (value as LinkValue).name;
}

/**
 * Lê um valor como o tipo atual da propriedade. Mudar o tipo não reescreve
 * os valores guardados: conversões seguras acontecem na leitura (texto vira
 * lista de um item, lista vira texto separado por vírgulas...). O que não
 * dá para converter (texto "amanhã" lido como data) volta como inválido, e o
 * painel mostra para a pessoa decidir. Nada se perde.
 */
export function readAs(value: PropertyValue, type: PropertyType): ReadValue {
  const text = asText(value);
  // Vazio vale para qualquer tipo: é o valor de uma propriedade recém-criada.
  if (text.trim() === "" && !(isLinkValue(value) && value.target)) return { ok: true, value: emptyValue(type) };
  switch (type) {
    case "text":
      return { ok: true, value: text };
    case "date":
      return typeof value === "string" && isIsoDate(value.trim())
        ? { ok: true, value: value.trim() }
        : { ok: false, raw: value, text };
    case "list":
    case "tags":
      if (Array.isArray(value)) return { ok: true, value };
      if (typeof value === "string") return { ok: true, value: value.trim() === "" ? [] : [value] };
      return { ok: true, value: [text] };
    case "link":
      if (isLinkValue(value)) return { ok: true, value };
      if (typeof value === "string" && value.trim() !== "") return { ok: true, value: { name: value.trim() } };
      return { ok: false, raw: value, text };
  }
}

/** Valor inicial ao criar uma propriedade de um tipo. */
export function emptyValue(type: PropertyType): PropertyValue {
  return type === "list" || type === "tags" ? [] : type === "link" ? { name: "" } : "";
}

export function sameValue(a: PropertyValue | undefined, b: PropertyValue | undefined): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Onde uma propriedade aparece no documento (ADR-038), para o Space inteiro:
 * sempre visível sob o título, no painel recolhível, ou só em "mostrar ocultas".
 */
export type PropertyVisibility = "pinned" | "panel" | "hidden";
export const PROPERTY_VISIBILITIES: readonly PropertyVisibility[] = ["pinned", "panel", "hidden"];

/** Propriedades do sistema: automáticas, só para leitura, de todo documento. */
export const SYSTEM_PROPERTIES = [
  { key: "$created", label: "Criado em" },
  { key: "$edited", label: "Editado em" },
] as const;
export type SystemPropertyKey = (typeof SYSTEM_PROPERTIES)[number]["key"];

export function isSystemProperty(name: string): name is SystemPropertyKey {
  return SYSTEM_PROPERTIES.some((p) => p.key === name);
}

/**
 * Propriedades padrão, como as do Obsidian: o nome é o mesmo do frontmatter
 * (para exportar e abrir lá) e o tipo é fixo, porque o app as lê.
 * `aliases`: outros nomes do documento; `[[Apelido]]` também o abre (ADR-047).
 */
export const STANDARD_PROPERTIES = [
  { name: "aliases", type: "list", hint: "Outros nomes desta página: [[apelido]] também a abre" },
  { name: "tags", type: "tags", hint: "Tags desta página: clique numa para ver as outras com ela (ADR-048)" },
] as const satisfies readonly { name: string; type: PropertyType; hint: string }[];

/** Tipo fixo de uma propriedade padrão; `undefined` para as outras. */
export function standardPropertyType(name: string): PropertyType | undefined {
  return STANDARD_PROPERTIES.find((p) => p.name === name)?.type;
}

/** Apelidos de um item (`aliases`): texto vira um apelido, lista vira vários; vazios saem. */
export function aliasesOf(properties: Readonly<Record<string, PropertyValue>> | undefined): string[] {
  const value = properties?.aliases;
  const list = typeof value === "string" ? [value] : Array.isArray(value) ? value : [];
  return list.map((a) => a.trim()).filter((a) => a !== "");
}

/** Tags da propriedade `tags`, sem o `#`; vazias saem (ADR-048). */
export function propertyTags(properties: Readonly<Record<string, PropertyValue>> | undefined): string[] {
  const value = properties?.tags;
  const list = typeof value === "string" ? value.split(/[,\s]+/) : Array.isArray(value) ? value : [];
  return list.map((t) => t.trim().replace(/^#+/, "")).filter((t) => t !== "");
}

/** Sem escolha gravada: as do sistema ficam ocultas, as outras no painel. */
export function defaultVisibility(name: string): PropertyVisibility {
  return isSystemProperty(name) ? "hidden" : "panel";
}
