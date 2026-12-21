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
  /** Título dentro do documento, escolhido depois de `#` (API 0.2.5). */
  readonly heading?: string;
}

export const MAX_LINK_CHOICES = 8;

/**
 * Opções do menu `[[`: documentos cujo nome contém o que foi digitado (os que
 * começam com o texto primeiro), sem o próprio documento. Se nenhum tiver
 * exatamente esse nome, a última opção é um link pendente com ele.
 */
export function linkChoices(
  documents: readonly DocumentSummary[],
  rawQuery: string,
  self: string,
  headingsOf?: (id: string) => readonly string[],
): LinkChoice[] {
  // Quem digita "[[Nome]]" inteiro não quer os colchetes no nome; depois do
  // "|" vem o texto a mostrar, como no Obsidian.
  const [rawName = "", ...rest] = rawQuery.replace(/\]+$/, "").split("|");
  const alias = rest.join("|").trim();
  // "Nome#Tít": os títulos daquele documento; "#Tít", os deste (como no Obsidian).
  const hashAt = rawName.indexOf("#");
  if (hashAt >= 0 && headingsOf) return headingChoices(documents, rawName, hashAt, self, alias, headingsOf);
  const query = rawName.trim();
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

function headingChoices(
  documents: readonly DocumentSummary[],
  rawName: string,
  hashAt: number,
  self: string,
  alias: string,
  headingsOf: (id: string) => readonly string[],
): LinkChoice[] {
  const docPart = rawName.slice(0, hashAt).trim();
  const wanted = fold(rawName.slice(hashAt + 1));
  let doc: DocumentSummary | undefined;
  if (docPart !== "") {
    const q = fold(docPart);
    doc = documents.find((d) => fold(d.name) === q) ?? documents.find((d) => fold(d.name).startsWith(q));
    if (!doc) return [];
  }
  const id = doc?.id ?? self;
  return headingsOf(id)
    .filter((h) => fold(h).includes(wanted))
    .slice(0, MAX_LINK_CHOICES)
    .map((heading) => ({
      // Título do próprio documento: sem alvo nem nome, como `[[#Título]]`.
      target: doc && doc.id !== self ? doc.id : "",
      name: doc && doc.id !== self ? doc.name : "",
      path: doc?.path ?? "",
      heading,
      ...(alias ? { alias } : {}),
    }));
}
