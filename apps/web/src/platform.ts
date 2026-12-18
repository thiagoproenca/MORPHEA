import type { Platform, RecentSpace, SpaceLocation } from "@morphea/app";
import { ulid, type SpaceStore } from "@morphea/core";
import {
  BrowserSpaceStore,
  openBrowserStorageFolder,
  pickSpaceFolder,
  requestPersistentStorage,
  requestWriteAccess,
  SpaceFolderRegistry,
  supportsFolderAccess,
  type RememberedFolder,
} from "@morphea/store-web";

const registry = new SpaceFolderRegistry();

function locationFor(handle: FileSystemDirectoryHandle, kind: RememberedFolder["kind"], name = handle.name): SpaceLocation {
  return {
    files: new BrowserSpaceStore(handle),
    folderName: name,
    kind,
    remember: (spaceId, spaceName) => registry.remember(spaceId, handle, { name: spaceName, kind }),
  };
}

/** Pasta das configurações do usuário no armazenamento privado do navegador. */
async function userStore(): Promise<SpaceStore | null> {
  try {
    const root = await navigator.storage.getDirectory();
    return new BrowserSpaceStore(await root.getDirectoryHandle("morphea-user", { create: true }));
  } catch {
    // Prévia dentro de outra página ou navegação privada antiga: segue sem guardar nada.
    return null;
  }
}

/** Dentro de outra página (iframe), o navegador bloqueia o seletor de pastas. */
const folderAccess = supportsFolderAccess() && window.self === window.top;

export const webPlatform: Platform = {
  id: "web",
  userStore,
  // Ctrl+W, Ctrl+N e Ctrl+T são do navegador e nem chegam à página (Ctrl+W fecharia a aba).
  keybindingOverrides: { "workbench.closeTab": "Alt+W", "explorer.newDocument": "Alt+N" },
  pickFolder: folderAccess
    ? async () => {
        const handle = await pickSpaceFolder();
        return handle ? locationFor(handle, "disk") : null;
      }
    : null,
  createInBrowser: async (name) => {
    void requestPersistentStorage();
    return locationFor(await openBrowserStorageFolder(ulid()), "browser", name);
  },
  confirm: async (message) => window.confirm(message),
  recent: async (): Promise<RecentSpace[]> =>
    (await registry.list()).map((f) => ({ key: f.key, name: f.name, kind: f.kind })),
  reopen: async (recent) => {
    const folder = await registry.get(recent.key);
    if (!folder) return null;
    // No disco, a permissão de escrita precisa ser pedida de novo, a partir deste clique.
    if ((await requestWriteAccess(folder.handle)) !== "granted") return null;
    return locationFor(folder.handle, folder.kind, folder.name);
  },
  forget: (key) => registry.forget(key),
  onClose: (guard) => {
    // O navegador não espera uma gravação assíncrona: começa a gravar e pede confirmação para sair.
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!guard.hasUnsaved()) return;
      void guard.flush().catch(() => undefined);
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  },
};
