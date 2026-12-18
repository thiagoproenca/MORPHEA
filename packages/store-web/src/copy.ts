import { assertSpacePath, type SpaceStore } from "@morphea/core";

/** Arquivo vindo de `<input type="file" webkitdirectory>` ou de arrastar uma pasta. */
export interface FolderFile {
  /** Caminho a partir da pasta escolhida, com ela no começo: "Faculdade/docs/01J….yjs". */
  readonly webkitRelativePath: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface CopyResult {
  copied: string[];
  /** Arquivos com caminho fora do padrão de um Space, deixados de fora. */
  skipped: string[];
}

/**
 * Copia uma pasta escolhida pelo usuário para um `SpaceStore`. É o caminho do
 * Firefox e do Safari, que não abrem pastas do disco para escrita: o Space
 * passa a viver no armazenamento do navegador, como cópia (Arquitetura > Abrir
 * um Space no navegador). A pasta escolhida (primeiro segmento do caminho) é removida.
 */
export async function copyFilesInto(files: Iterable<FolderFile>, target: SpaceStore): Promise<CopyResult> {
  const result: CopyResult = { copied: [], skipped: [] };
  for (const file of files) {
    const path = file.webkitRelativePath.split("/").slice(1).join("/");
    try {
      assertSpacePath(path);
    } catch {
      result.skipped.push(file.webkitRelativePath);
      continue;
    }
    await target.write(path, new Uint8Array(await file.arrayBuffer()));
    result.copied.push(path);
  }
  result.copied.sort();
  return result;
}
