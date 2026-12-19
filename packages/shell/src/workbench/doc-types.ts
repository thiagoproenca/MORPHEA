import type { DocumentTypeDefinition, PluginHost } from "@morphea/plugin-api";

/** Tipo criado por "Novo documento", pelo Ctrl+N e pela página associada (ADR-026). */
export const DEFAULT_DOCUMENT_TYPE = "page";

/** Tipo da Nota de texto puro (ADR-026). */
export const NOTE_DOCUMENT_TYPE = "text";

/** A Página, se estiver instalada; senão, o primeiro tipo registrado. */
export function defaultDocumentType(host: PluginHost): DocumentTypeDefinition | undefined {
  return host.documentTypes.get(DEFAULT_DOCUMENT_TYPE) ?? host.documentTypes.all()[0];
}

/** "Nova página", "Nova nota"; para tipos sem rótulo, "Novo: Canvas". */
export function createLabel(type: DocumentTypeDefinition): string {
  return type.createLabel ?? `Novo: ${type.title}`;
}
