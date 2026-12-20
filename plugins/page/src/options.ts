import { pt } from "@blocknote/core/locales";
import { CollaborationExtension } from "@blocknote/core/yjs";
import type { DocumentAssets, Y } from "@morphea/plugin-api";
import { FRAGMENT_KEY, pageSchema } from "./schema";

/**
 * Opções do editor da Página. Ficam fora do componente para os testes usarem
 * exatamente as mesmas.
 *
 * O documento já é um Y.Doc salvo pelo núcleo: o BlockNote edita o fragmento
 * direto, pela extensão de colaboração, sem servidor. Na 0.58 a ligação é só
 * por `extensions`; uma opção `collaboration` solta é aceita e ignorada.
 */
export function pageEditorOptions(doc: Y.Doc, name: string, assets?: DocumentAssets) {
  return {
    // Anexos (ADR-040): o bloco guarda "asset:<hash>"; mostrar pede o endereço
    // ao app. Sem onde guardar, o envio some do menu e só links entram.
    ...(assets
      ? { uploadFile: (file: File) => assets.upload(file), resolveFileUrl: (url: string) => assets.url(url) }
      : {}),
    schema: pageSchema,
    dictionary: {
      ...pt,
      placeholders: { ...pt.placeholders, default: "Escreva, ou digite “/” para blocos" },
      file_panel: {
        upload: {
          title: "Enviar",
          file_placeholder: {
            image: "Enviar imagem",
            video: "Enviar vídeo",
            audio: "Enviar áudio",
            file: "Enviar arquivo",
          },
          upload_error: "Não foi possível enviar o arquivo",
        },
        embed: {
          title: "Link",
          embed_button: {
            image: "Usar imagem do link",
            video: "Usar vídeo do link",
            audio: "Usar áudio do link",
            file: "Usar arquivo do link",
          },
          url_placeholder: "Cole o endereço (https://…)",
        },
      },
    },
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
