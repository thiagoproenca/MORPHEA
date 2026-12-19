import type { DocumentSummary } from "@morphea/plugin-api";

/** Sem acentos e sem diferença de maiúsculas, para buscar "calculo" e achar "Cálculo". */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").trim();
}

export interface LinkChoice {
  /** ID do alvo; vazio para um link pendente (a página ainda não existe). */
  readonly target: string;
  readonly name: string;
  readonly path: string;
  readonly docType?: string;
  /** Texto escolhido com `|`, mostrado no lugar do nome. */
  readonly alias?: string;
}

export const MAX_LINK_CHOICES = 8;

/**
 * Opções do menu `[[`: documentos cujo nome contém o que foi digitado (os que
 * começam com o texto primeiro), sem o próprio documento. Se nenhum tiver
 * exatamente esse nome, a última opção é um link pendente com ele.
 */
export function linkChoices(documents: readonly DocumentSummary[], rawQuery: string, self: string): LinkChoice[] {
  // Quem digita "[[Nome]]" inteiro não quer os colchetes no nome; depois do
  // "|" vem o texto a mostrar, como no Obsidian.
  const [rawName = "", ...rest] = rawQuery.replace(/\]+$/, "").split("|");
  const query = rawName.trim();
  const alias = rest.join("|").trim();
  const q = fold(query);
  const scored: { doc: DocumentSummary; rank: number }[] = [];
  for (const doc of documents) {
    if (doc.id === self) continue;
    const name = fold(doc.name);
    const at = name.indexOf(q);
    if (at < 0) continue;
    scored.push({ doc, rank: name === q ? 0 : at === 0 ? 1 : 2 });
  }
  scored.sort((a, b) => a.rank - b.rank || a.doc.name.localeCompare(b.doc.name, "pt-BR"));
  const choices: LinkChoice[] = scored
    .slice(0, MAX_LINK_CHOICES)
    .map(({ doc }) => ({ target: doc.id, name: doc.name, path: doc.path, docType: doc.docType, ...(alias ? { alias } : {}) }));
  const exact = scored.some((s) => s.rank === 0);
  if (query !== "" && !exact) choices.push({ target: "", name: query, path: "", ...(alias ? { alias } : {}) });
  return choices;
}
