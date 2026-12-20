import type { DocumentTypeDefinition, PluginHost } from "@morphea/plugin-api";

/** Tipo criado por "Novo documento", pelo Ctrl+N e pela página associada (ADR-026). */
export const DEFAULT_DOCUMENT_TYPE = "page";

/** Tipo da Nota de texto puro (ADR-026). */
export const NOTE_DOCUMENT_TYPE = "text";

/** Tipos com a visão Markdown só para leitura (ADR-037): a Nota já é texto. */
export const MARKDOWN_VIEW_TYPES: ReadonlySet<string> = new Set([DEFAULT_DOCUMENT_TYPE]);

/** A Página, se estiver instalada; senão, o primeiro tipo registrado. */
export function defaultDocumentType(host: PluginHost): DocumentTypeDefinition | undefined {
  // Tipos de arquivo importado (ADR-040) não nascem vazios.
  return host.documentTypes.get(DEFAULT_DOCUMENT_TYPE) ?? host.documentTypes.all().find((t) => !t.importFile);
}

/** "Nova página", "Nova nota"; para tipos sem rótulo, "Novo: Canvas". */
export function createLabel(type: DocumentTypeDefinition): string {
  return type.createLabel ?? `Novo: ${type.title}`;
}
