import { assertSpacePath, type SpaceStore } from "@morphea/core";

/**
 * `SpaceStore` sobre uma pasta do navegador (`FileSystemDirectoryHandle`).
 *
 * Serve para os dois casos da versão web (Arquitetura > Abrir um Space no navegador):
 * - Chrome e Edge: a pasta do Space no disco, escolhida pelo usuário, como um cofre do Obsidian;
 * - qualquer navegador: uma pasta no armazenamento privado do navegador (OPFS).
 *
 * Atomicidade: `createWritable` grava numa cópia temporária e só troca o
 * arquivo em `close()`. Se algo falhar antes, a gravação é abortada e o
 * arquivo antigo fica intacto. No Chrome, a cópia temporária aparece na
 * pasta como `<nome>.crswap` enquanto dura; `list` a ignora.
 */
export class BrowserSpaceStore implements SpaceStore {
  constructor(readonly root: FileSystemDirectoryHandle) {}

  async read(path: string): Promise<Uint8Array | null> {
    const { dirs, name } = split(path);
    const dir = await this.directory(dirs, false);
    if (!dir) return null;
    let file: File;
    try {
      file = await (await dir.getFileHandle(name)).getFile();
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
    return new Uint8Array(await file.arrayBuffer());
  }

  async write(path: string, data: Uint8Array): Promise<void> {
    const { dirs, name } = split(path);
    const dir = (await this.directory(dirs, true)) as FileSystemDirectoryHandle;
    const handle = await dir.getFileHandle(name, { create: true });
    const writable = await handle.createWritable({ keepExistingData: false });
    try {
      // Copia: o chamador pode mudar o array enquanto a gravação anda.
      await writable.write(data.slice());
    } catch (error) {
      await writable.abort().catch(() => undefined);
      throw error;
    }
    await writable.close();
  }

  async delete(path: string): Promise<void> {
    const { dirs, name } = split(path);
    const dir = await this.directory(dirs, false);
    if (!dir) return;
    try {
      await dir.removeEntry(name);
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }

  async list(prefix = ""): Promise<string[]> {
    // Desce direto até a pasta do prefixo ("docs/" → docs) em vez de varrer o Space todo.
    const cut = prefix.lastIndexOf("/");
    const base = cut < 0 ? "" : prefix.slice(0, cut);
    const dir = base === "" ? this.root : await this.directory(base.split("/"), false).catch(() => null);
    if (!dir) return [];
    const out: string[] = [];
    await walk(dir, base === "" ? "" : `${base}/`, out);
    return out.filter((p) => p.startsWith(prefix)).sort();
  }

  /** Pasta dentro do Space; `null` se não existir e `create` for falso. */
  private async directory(parts: readonly string[], create: boolean): Promise<FileSystemDirectoryHandle | null> {
    let dir = this.root;
    for (const part of parts) {
      try {
        dir = await dir.getDirectoryHandle(part, { create });
      } catch (error) {
        if (!create && isNotFound(error)) return null;
        throw error;
      }
    }
    return dir;
  }
}

function split(path: string): { dirs: string[]; name: string } {
  const parts = assertSpacePath(path).split("/");
  const name = parts.pop() as string;
  return { dirs: parts, name };
}

function isNotFound(error: unknown): boolean {
  // TypeMismatchError: existe com o outro tipo (pasta no lugar de arquivo); para leitura, é "não há arquivo".
  return error instanceof DOMException && (error.name === "NotFoundError" || error.name === "TypeMismatchError");
}

async function walk(dir: FileSystemDirectoryHandle, prefix: string, out: string[]): Promise<void> {
  for await (const [name, handle] of entries(dir)) {
    const path = `${prefix}${name}`;
    if (handle.kind === "directory") {
      await walk(handle as FileSystemDirectoryHandle, `${path}/`, out);
    } else if (!name.endsWith(".crswap") && isValidPath(path)) {
      out.push(path);
    }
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

/** `entries()` existe nos navegadores, mas não na lib DOM padrão do TypeScript. */
function entries(dir: FileSystemDirectoryHandle): AsyncIterable<[string, FileSystemHandle]> {
  return (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries();
}
