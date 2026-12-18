/**
 * Como a versão web chega à pasta de um Space.
 *
 * - Chrome e Edge: `pickSpaceFolder` abre o seletor de pastas do sistema.
 *   A permissão vale para a sessão; depois de recarregar, a pasta lembrada
 *   (`SpaceFolderRegistry`) precisa de `requestWriteAccess`, chamado a partir
 *   de um clique do usuário.
 * - Firefox e Safari não têm o seletor de pastas. O Space fica numa pasta do
 *   armazenamento privado do navegador (`openBrowserStorageFolder`), e uma pasta
 *   do disco pode ser copiada para lá com `copyFilesInto`.
 */

export type AccessState = "granted" | "denied" | "prompt";

/** Partes da File System Access API que ainda não estão na lib DOM do TypeScript. */
interface PermissionHandle {
  queryPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
}
type DirectoryPicker = (options?: { id?: string; mode?: "read" | "readwrite" }) => Promise<FileSystemDirectoryHandle>;

const BROWSER_STORAGE_ROOT = "spaces";
const SPACE_KEY = /^[0-9A-Za-z_-]{1,64}$/;

/** true no Chrome e no Edge, onde a web abre a pasta do Space no disco. */
export function supportsFolderAccess(): boolean {
  return typeof (globalThis as { showDirectoryPicker?: unknown }).showDirectoryPicker === "function";
}

/**
 * Pede ao usuário a pasta do Space, já com permissão de escrita.
 * Devolve `null` se ele cancelar. Precisa ser chamado a partir de um clique.
 */
export async function pickSpaceFolder(): Promise<FileSystemDirectoryHandle | null> {
  const picker = (globalThis as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker;
  if (!picker) throw new Error("Este navegador não abre pastas do disco; use o armazenamento do navegador");
  try {
    return await picker({ id: "morphea-space", mode: "readwrite" });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return null;
    throw error;
  }
}

/** Estado da permissão de escrita, sem perguntar nada ao usuário. */
export async function queryWriteAccess(dir: FileSystemDirectoryHandle): Promise<AccessState> {
  const handle = dir as unknown as Partial<PermissionHandle>;
  // OPFS não tem permissões: é sempre do próprio site.
  if (typeof handle.queryPermission !== "function") return "granted";
  return handle.queryPermission({ mode: "readwrite" });
}

/**
 * Pede permissão de escrita se ainda não houver. Mostra o aviso do navegador,
 * então precisa ser chamado a partir de um clique ("Reabrir Faculdade").
 */
export async function requestWriteAccess(dir: FileSystemDirectoryHandle): Promise<AccessState> {
  const state = await queryWriteAccess(dir);
  if (state !== "prompt") return state;
  return (dir as unknown as PermissionHandle).requestPermission({ mode: "readwrite" });
}

/**
 * Pasta de um Space no armazenamento privado do navegador (OPFS), criada se
 * não existir. `key` identifica o Space no navegador (ex.: o spaceId).
 */
export async function openBrowserStorageFolder(key: string): Promise<FileSystemDirectoryHandle> {
  if (!SPACE_KEY.test(key)) throw new Error(`Chave de Space inválida: ${key}`);
  const root = await navigator.storage.getDirectory();
  const spaces = await root.getDirectoryHandle(BROWSER_STORAGE_ROOT, { create: true });
  return spaces.getDirectoryHandle(key, { create: true });
}

/** Spaces guardados no armazenamento do navegador. */
export async function listBrowserStorageFolders(): Promise<string[]> {
  const root = await navigator.storage.getDirectory();
  let spaces: FileSystemDirectoryHandle;
  try {
    spaces = await root.getDirectoryHandle(BROWSER_STORAGE_ROOT);
  } catch {
    return [];
  }
  const out: string[] = [];
  for await (const [name, handle] of (spaces as unknown as {
    entries(): AsyncIterable<[string, FileSystemHandle]>;
  }).entries()) {
    if (handle.kind === "directory") out.push(name);
  }
  return out.sort();
}

/** Apaga um Space do armazenamento do navegador. A interface confirma antes. */
export async function deleteBrowserStorageFolder(key: string): Promise<void> {
  if (!SPACE_KEY.test(key)) throw new Error(`Chave de Space inválida: ${key}`);
  const root = await navigator.storage.getDirectory();
  try {
    const spaces = await root.getDirectoryHandle(BROWSER_STORAGE_ROOT);
    await spaces.removeEntry(key, { recursive: true });
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "NotFoundError")) throw error;
  }
}

/**
 * Pede ao navegador que não apague o armazenamento do site quando faltar
 * espaço. Sem isso, um Space guardado no navegador pode sumir. Devolve se
 * o pedido foi aceito (o Chrome decide sozinho; o Firefox pergunta ao usuário).
 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}
