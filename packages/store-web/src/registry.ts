/**
 * Pastas de Space lembradas pelo navegador, para reabrir depois de recarregar
 * (portão do M0: "nada se perde ao recarregar").
 *
 * O navegador permite guardar um `FileSystemDirectoryHandle` no IndexedDB;
 * a permissão de escrita, não. Ao reabrir, a interface chama
 * `requestWriteAccess` a partir de um clique.
 */

export interface RememberedFolder {
  /** spaceId do Space aberto nessa pasta. */
  readonly key: string;
  readonly handle: FileSystemDirectoryHandle;
  /** Nome do Space, para a lista de Spaces recentes. */
  readonly name: string;
  /** Pasta do disco ou armazenamento do navegador. */
  readonly kind: "disk" | "browser";
  readonly lastOpenedAt: number;
}

const DB_NAME = "morphea";
const DB_VERSION = 1;
const STORE = "space-folders";

export class SpaceFolderRegistry {
  private db: Promise<IDBDatabase> | null = null;

  constructor(private readonly dbName = DB_NAME) {}

  async remember(
    key: string,
    handle: FileSystemDirectoryHandle,
    options: { name?: string; kind?: RememberedFolder["kind"]; now?: number } = {},
  ): Promise<void> {
    const entry: RememberedFolder = {
      key,
      handle,
      name: options.name ?? handle.name,
      kind: options.kind ?? "disk",
      lastOpenedAt: options.now ?? Date.now(),
    };
    await this.request("readwrite", (store) => store.put(entry));
  }

  async get(key: string): Promise<RememberedFolder | undefined> {
    return this.request("readonly", (store) => store.get(key) as IDBRequest<RememberedFolder | undefined>);
  }

  /** Mais recentes primeiro. */
  async list(): Promise<RememberedFolder[]> {
    const all = await this.request("readonly", (store) => store.getAll() as IDBRequest<RememberedFolder[]>);
    return all.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
  }

  /** Esquece a pasta. Os arquivos no disco não são tocados. */
  async forget(key: string): Promise<void> {
    await this.request("readwrite", (store) => store.delete(key));
  }

  close(): void {
    void this.db?.then((db) => db.close());
    this.db = null;
  }

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(this.dbName, DB_VERSION);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(STORE, { keyPath: "key" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return this.db;
  }

  private async request<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      // Resolve quando a transação confirma, não só quando o pedido termina.
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }
}
