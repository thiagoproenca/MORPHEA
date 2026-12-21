import type { DocumentSummary, IndexedBlock } from "@morphea/plugin-api";

/** Sem acentos e sem diferença de maiúsculas, para buscar "calculo" e achar "Cálculo". */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").trim();
}

/** Começo de um texto longo, para caber numa linha de menu ou num link. */
export function shorten(text: string, max = 48): string {
  const t = text.replace(/…$/, "");
  return t.length > max ? `${t.slice(0, max).trimEnd()}…` : text;
}

export interface LinkChoice {
  /** ID do alvo; vazio para um link pendente (a página ainda não existe). */
  readonly target: string;
  readonly name: string;
  readonly path: string;
  readonly docType?: string;
  /** Texto escolhido com `|`, mostrado no lugar do nome. */
  readonly alias?: string;
  /** Título dentro do documento, escolhido depois de `#` (API 0.2.5); `^id` para um bloco (ADR-046). */
  readonly heading?: string;
  /** Começo do texto do bloco escolhido depois de `#^`. */
  readonly blockText?: string;
  /** Achado por um apelido (`aliases`, ADR-047): o link mostra o apelido, como no Obsidian. */
  readonly viaAlias?: string;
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
  blocksOf?: (id: string) => readonly IndexedBlock[],
): LinkChoice[] {
  // Quem digita "[[Nome]]" inteiro não quer os colchetes no nome; depois do
  // "|" vem o texto a mostrar, como no Obsidian.
  const [rawName = "", ...rest] = rawQuery.replace(/\]+$/, "").split("|");
  const alias = rest.join("|").trim();
  // "Nome#Tít": os títulos daquele documento; "#Tít", os deste (como no Obsidian).
  const hashAt = rawName.indexOf("#");
  // "Nome#^texto": os blocos daquele documento, buscando pelo texto (ADR-046).
  if (hashAt >= 0 && blocksOf && rawName.slice(hashAt + 1).trimStart().startsWith("^")) {
    return blockChoices(documents, rawName, hashAt, self, alias, blocksOf);
  }
  if (hashAt >= 0 && headingsOf) return headingChoices(documents, rawName, hashAt, self, alias, headingsOf);
  const query = rawName.trim();
  const q = fold(query);
  const scored: { doc: DocumentSummary; rank: number; via?: string }[] = [];
  const rankOf = (text: string) => {
    const f = fold(text);
    const at = f.indexOf(q);
    return at < 0 ? -1 : f === q ? 0 : at === 0 ? 1 : 2;
  };
  for (const doc of documents) {
    if (doc.id === self) continue;
    const rank = rankOf(doc.name);
    if (rank >= 0) scored.push({ doc, rank });
    // Apelidos (ADR-047): cada um que bate é uma opção, logo depois do nome de mesma força.
    else if (q !== "") {
      for (const via of doc.aliases ?? []) {
        const r = rankOf(via);
        if (r >= 0) scored.push({ doc, rank: r + 0.5, via });
      }
    }
  }
  scored.sort((a, b) => a.rank - b.rank || (a.via ?? a.doc.name).localeCompare(b.via ?? b.doc.name, "pt-BR"));
  const choices: LinkChoice[] = scored.slice(0, MAX_LINK_CHOICES).map(({ doc, via }) => ({
    target: doc.id,
    name: doc.name,
    path: doc.path,
    docType: doc.docType,
    ...(alias || via ? { alias: alias || (via as string) } : {}),
    ...(via ? { viaAlias: via } : {}),
  }));
  const exact = scored.some((s) => s.rank === 0 || s.rank === 0.5);
  if (query !== "" && !exact) choices.push({ target: "", name: query, path: "", ...(alias ? { alias } : {}) });
  return choices;
}

/** O documento antes do `#`: pelo nome exato, ou o primeiro que começa com ele. Vazio = este. */
function docBefore(documents: readonly DocumentSummary[], rawName: string, hashAt: number): DocumentSummary | null | undefined {
  const docPart = rawName.slice(0, hashAt).trim();
  if (docPart === "") return null;
  const q = fold(docPart);
  return (
    documents.find((d) => fold(d.name) === q) ??
    documents.find((d) => d.aliases?.some((a) => fold(a) === q)) ??
    documents.find((d) => fold(d.name).startsWith(q))
  );
}

function blockChoices(
  documents: readonly DocumentSummary[],
  rawName: string,
  hashAt: number,
  self: string,
  alias: string,
  blocksOf: (id: string) => readonly IndexedBlock[],
): LinkChoice[] {
  const doc = docBefore(documents, rawName, hashAt);
  if (doc === undefined) return [];
  const wanted = fold(rawName.slice(hashAt + 1).trimStart().slice(1));
  const other = doc !== null && doc.id !== self;
  return blocksOf(doc?.id ?? self)
    .filter((b) => fold(b.text).includes(wanted))
    .slice(0, MAX_LINK_CHOICES)
    .map((b) => ({
      // Bloco do próprio documento: sem alvo nem nome, como `[[#^id]]`.
      target: other ? doc.id : "",
      name: other ? doc.name : "",
      path: doc?.path ?? "",
      heading: `^${b.id}`,
      blockText: b.text,
      ...(alias ? { alias } : {}),
    }));
}

function headingChoices(
  documents: readonly DocumentSummary[],
  rawName: string,
  hashAt: number,
  self: string,
  alias: string,
  headingsOf: (id: string) => readonly string[],
): LinkChoice[] {
  const wanted = fold(rawName.slice(hashAt + 1));
  const found = docBefore(documents, rawName, hashAt);
  if (found === undefined) return [];
  const doc = found ?? undefined;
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
