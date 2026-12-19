import { pt } from "@blocknote/core/locales";
import { CollaborationExtension } from "@blocknote/core/yjs";
import type { Y } from "@morphea/plugin-api";
import { FRAGMENT_KEY, pageSchema } from "./schema";

/**
 * Opções do editor da Página. Ficam fora do componente para os testes usarem
 * exatamente as mesmas.
 *
 * O documento já é um Y.Doc salvo pelo núcleo: o BlockNote edita o fragmento
 * direto, pela extensão de colaboração, sem servidor. Na 0.58 a ligação é só
 * por `extensions`; uma opção `collaboration` solta é aceita e ignorada.
 */
export function pageEditorOptions(doc: Y.Doc, name: string) {
  return {
    schema: pageSchema,
    dictionary: { ...pt, placeholders: { ...pt.placeholders, default: "Escreva, ou digite “/” para blocos" } },
    extensions: [
      CollaborationExtension({
        fragment: doc.getXmlFragment(FRAGMENT_KEY),
        user: { name: "Você", color: "#7c5cff" },
      }),
    ],
    domAttributes: {
      editor: { "aria-label": name, role: "textbox", "aria-multiline": "true" },
    },
  };
}
