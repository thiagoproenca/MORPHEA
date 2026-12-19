import { BlockNoteSchema, defaultBlockSpecs, defaultInlineContentSpecs } from "@blocknote/core";
import { wikilinkSpec } from "./wikilink";

export { FRAGMENT_KEY } from "./keys";

// Imagem, vídeo, áudio e arquivo dependem de guardar anexos na pasta do Space,
// que chega num passo próprio do M1. Até lá ficam fora do menu "/".
const { image: _image, video: _video, audio: _audio, file: _file, ...blockSpecs } = defaultBlockSpecs;

/** Blocos da Página: só pacotes MPL-2.0 do BlockNote (ADR-031). */
export const pageSchema = BlockNoteSchema.create({
  blockSpecs,
  inlineContentSpecs: { ...defaultInlineContentSpecs, wikilink: wikilinkSpec },
});
