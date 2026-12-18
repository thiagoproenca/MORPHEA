/**
 * Armazenamento físico de um Space (ADR-003, ADR-010, ADR-018).
 *
 * Um `SpaceStore` guarda bytes por caminho dentro da pasta do Space. Ele não
 * sabe nada de Yjs, árvore ou documentos: isso é o formato, que vive em
 * `@morphea/store-yjs`. Assim, os adaptadores (memória, navegador, desktop)
 * só precisam ler e gravar arquivos, e o formato funciona sobre qualquer um.
 *
 * Caminhos são relativos à pasta do Space, separados por "/", sem "." nem "..".
 * Exemplos: "space.yjs", "docs/01J9Z3K8Q4W5E6R7T8Y9U0I1O2.yjs".
 */
export interface SpaceStore {
  /** Conteúdo do arquivo, ou `null` se ele não existe. */
  read(path: string): Promise<Uint8Array | null>;

  /**
   * Grava o arquivo inteiro, criando as pastas que faltarem.
   *
   * Contrato de atomicidade: se o processo cair no meio da gravação, o arquivo
   * fica com o conteúdo antigo ou com o novo, nunca com uma mistura. Adaptadores
   * de disco cumprem isso gravando num arquivo temporário e renomeando.
   * A promessa só resolve depois que os bytes estão no armazenamento
   * (RNF-REL-001: nada aparece como salvo antes disso).
   */
  write(path: string, data: Uint8Array): Promise<void>;

  /** Remove o arquivo. Não falha se ele não existe. */
  delete(path: string): Promise<void>;

  /** Caminhos dos arquivos que começam com `prefix` (ex.: "docs/"), em ordem. */
  list(prefix?: string): Promise<string[]>;
}

export class SpacePathError extends Error {
  constructor(readonly path: string) {
    super(`Caminho inválido dentro do Space: ${JSON.stringify(path)}`);
    this.name = "SpacePathError";
  }
}

// Letras (inclusive acentuadas), dígitos, espaço e . _ - em cada segmento.
const SEGMENT = /^[\p{L}\p{N} ._-]+$/u;

/**
 * Valida um caminho relativo ao Space e o devolve como veio.
 * Impede sair da pasta do Space ("..", caminho absoluto, barra invertida).
 */
export function assertSpacePath(path: string): string {
  if (path.length === 0 || path.length > 1024) throw new SpacePathError(path);
  for (const segment of path.split("/")) {
    if (segment === "" || segment === "." || segment === ".." || !SEGMENT.test(segment)) {
      throw new SpacePathError(path);
    }
  }
  return path;
}
