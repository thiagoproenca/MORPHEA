import { BlockNoteEditor } from "@blocknote/core";
import { blocksToYXmlFragment } from "@blocknote/core/yjs";
import type { Y } from "@morphea/plugin-api";
import { FRAGMENT_KEY, pageSchema } from "./schema";

/**
 * Escreve Markdown numa Página ainda vazia: títulos, listas, tarefas,
 * citações, código e tabelas viram blocos. Serve para conteúdo de exemplo e,
 * mais adiante, para importar arquivos .md. Carrega o BlockNote: importe
 * este módulo sob demanda (`@morphea/plugin-page/seed`).
 */
export async function writeMarkdown(doc: Y.Doc, markdown: string): Promise<void> {
  const fragment = doc.getXmlFragment(FRAGMENT_KEY);
  if (fragment.length > 0) throw new Error("A Página já tem conteúdo");
  const editor = BlockNoteEditor.create({ schema: pageSchema });
  const blocks = await editor.tryParseMarkdownToBlocks(markdown);
  blocksToYXmlFragment(editor, blocks, fragment);
}
