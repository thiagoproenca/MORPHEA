import { assertSpacePath, type SpaceStore } from "./space-store";

/**
 * `SpaceStore` em memória, para testes e para a demonstração web sem pasta.
 * Copia os bytes na entrada e na saída, como um disco faria: mudar o array
 * depois de gravar não altera o que foi guardado.
 */
export class MemorySpaceStore implements SpaceStore {
  private readonly files = new Map<string, Uint8Array>();

  async read(path: string): Promise<Uint8Array | null> {
    const data = this.files.get(assertSpacePath(path));
    return data ? data.slice() : null;
  }

  async write(path: string, data: Uint8Array): Promise<void> {
    this.files.set(assertSpacePath(path), data.slice());
  }

  async delete(path: string): Promise<void> {
    this.files.delete(assertSpacePath(path));
  }

  async list(prefix = ""): Promise<string[]> {
    return [...this.files.keys()].filter((p) => p.startsWith(prefix)).sort();
  }
}
