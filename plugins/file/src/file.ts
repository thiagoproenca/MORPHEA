import type { ImportedFile, Y } from "@morphea/plugin-api";

/** Nome do `Y.Map` com o arquivo, dentro do `Y.Doc` do documento. */
export const FILE_KEY = "file";

export interface StoredFile {
  readonly ref: string;
  readonly mime: string;
  readonly size: number;
  /** Nome quando chegou, para salvar uma cópia com a extensão certa. */
  readonly name: string;
}

export function writeFile(doc: Y.Doc, file: ImportedFile): void {
  const map = doc.getMap<unknown>(FILE_KEY);
  doc.transact(() => {
    map.set("ref", file.ref);
    map.set("mime", file.mime);
    map.set("size", file.size);
    map.set("name", file.name);
  });
}

export function readFile(doc: Y.Doc): StoredFile | null {
  const map = doc.getMap<unknown>(FILE_KEY);
  const ref = map.get("ref");
  if (typeof ref !== "string" || !ref.startsWith("asset:")) return null;
  const mime = map.get("mime");
  const size = map.get("size");
  const name = map.get("name");
  return {
    ref,
    mime: typeof mime === "string" ? mime : "application/octet-stream",
    size: typeof size === "number" ? size : 0,
    name: typeof name === "string" ? name : "arquivo",
  };
}

export type Viewer = "pdf" | "image" | "video" | "audio" | "text" | "none";

/** Texto que dá para ler direto: o visualizador mostra o conteúdo. */
const TEXT_TYPES = ["application/json", "application/xml", "application/x-yaml", "application/yaml"];
const TEXT_EXTENSIONS = /\.(txt|md|markdown|csv|tsv|json|xml|ya?ml|log|ini|toml)$/i;

export function viewerFor(mime: string, name: string): Viewer {
  if (mime === "application/pdf" || /\.pdf$/i.test(name)) return "pdf";
  // SVG pode ter script: mostrado como imagem (<img>), nunca como página.
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("text/") || TEXT_TYPES.includes(mime) || TEXT_EXTENSIONS.test(name)) return "text";
  return "none";
}

/** Ícone do arquivo pelo tipo, para a ficha e o Explorador. */
export function iconFor(viewer: Viewer): string {
  return { pdf: "file-text", image: "file-image", video: "file-video-camera", audio: "file-music", text: "file-code", none: "file" }[
    viewer
  ];
}

const UNITS = ["bytes", "KB", "MB", "GB"];

export function formatSize(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  const text = unit === 0 ? String(value) : value.toLocaleString("pt-BR", { maximumFractionDigits: value < 10 ? 1 : 0 });
  return `${text} ${UNITS[unit]}`;
}
