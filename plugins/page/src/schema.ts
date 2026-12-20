import { BlockNoteSchema, defaultBlockSpecs, defaultInlineContentSpecs } from "@blocknote/core";
import { wikilinkSpec } from "./wikilink";

export { FRAGMENT_KEY } from "./keys";

/** Blocos da Página: só pacotes MPL-2.0 do BlockNote (ADR-031). */
export const pageSchema = BlockNoteSchema.create({
  // Imagem, vídeo, áudio e arquivo guardam anexos na pasta do Space (ADR-040).
  blockSpecs: defaultBlockSpecs,
  inlineContentSpecs: { ...defaultInlineContentSpecs, wikilink: wikilinkSpec },
});
