import { assertSpacePath, type SpaceStore } from "@morphea/core";

/**
 * O pouco de sistema de arquivos que o `FsSpaceStore` usa. No app desktop é o
 * plugin de arquivos do Tauri (`tauriFileSystem`); nos testes, o do Node.
 * Caminhos são absolutos.
 */
export interface FileSystem {
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, data: Uint8Array): Promise<void>;
  /** Troca o destino se ele existir (no Windows também). */
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  mkdir(path: string): Promise<void>;
  readDir(path: string): Promise<readonly { name: string; isDirectory: boolean; isFile: boolean }[]>;
  exists(path: string): Promise<boolean>;
}

/** Sufixo dos arquivos temporários de uma gravação em andamento; `list` os ignora. */
const TEMP_SUFFIX = ".morphea-tmp";

/**
 * `SpaceStore` sobre uma pasta do disco (desktop). Gravação atômica: o
 * conteúdo vai para um arquivo temporário ao lado e só depois troca de nome
 * com o arquivo final. Se o app cair no meio, sobra o arquivo antigo inteiro
 * (e um temporário, que a próxima gravação substitui).
 */
export class FsSpaceStore implements SpaceStore {
  readonly root: string;

  constructor(
    root: string,
    private readonly fs: FileSystem,
  ) {
    // Barra normal serve no Windows também; tira a barra final para não duplicar.
    this.root = root.replace(/[\\/]+$/, "");
    if (this.root === "") throw new Error("A pasta do Space precisa ser um caminho absoluto");
  }

  async read(path: string): Promise<Uint8Array | null> {
    const full = this.full(path);
    if (!(await this.fs.exists(full))) return null;
    try {
      return await this.fs.readFile(full);
    } catch (error) {
      // Apagado entre a verificação e a leitura: é o mesmo que não existir.
      if (!(await this.fs.exists(full))) return null;
      throw error;
    }
  }

  async write(path: string, data: Uint8Array): Promise<void> {
    const full = this.full(path);
    const slash = full.lastIndexOf("/");
    await this.fs.mkdir(full.slice(0, slash));
    const temp = `${full}.${Math.random().toString(36).slice(2, 10)}${TEMP_SUFFIX}`;
    try {
      // Copia: o chamador pode mudar o array enquanto a gravação anda.
      await this.fs.writeFile(temp, data.slice());
      await this.fs.rename(temp, full);
    } catch (error) {
      await this.fs.remove(temp).catch(() => undefined);
      throw error;
    }
  }

  async delete(path: string): Promise<void> {
    const full = this.full(path);
    if (await this.fs.exists(full)) await this.fs.remove(full);
  }

  async list(prefix = ""): Promise<string[]> {
    const cut = prefix.lastIndexOf("/");
    const base = cut < 0 ? "" : prefix.slice(0, cut);
    const dir = base === "" ? this.root : `${this.root}/${base}`;
    if (base !== "" && !(await this.fs.exists(dir))) return [];
    const out: string[] = [];
    await this.walk(dir, base === "" ? "" : `${base}/`, out);
    return out.filter((p) => p.startsWith(prefix)).sort();
  }

  private async walk(dir: string, relative: string, out: string[]): Promise<void> {
    for (const entry of await this.fs.readDir(dir)) {
      const path = `${relative}${entry.name}`;
      if (entry.isDirectory) await this.walk(`${dir}/${entry.name}`, `${path}/`, out);
      else if (entry.isFile && !entry.name.endsWith(TEMP_SUFFIX) && isValidPath(path)) out.push(path);
    }
  }

  private full(path: string): string {
    return `${this.root}/${assertSpacePath(path)}`;
  }
}

/** Arquivos de outros programas com nomes fora do padrão não entram na lista. */
function isValidPath(path: string): boolean {
  try {
    assertSpacePath(path);
    return true;
  } catch {
    return false;
  }
}
