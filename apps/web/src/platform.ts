import type { Platform, RecentSpace, RecoveryJournal, SpaceLocation } from "@morphea/app";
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

/** Cache do app (índices dos Spaces, ADR-044) no armazenamento privado do navegador. */
async function cacheStore(): Promise<SpaceStore | null> {
  try {
    const root = await navigator.storage.getDirectory();
    return new BrowserSpaceStore(await root.getDirectoryHandle("morphea-cache", { create: true }));
  } catch {
    return null;
  }
}

/**
 * Diário de recuperação no `localStorage`, que o navegador grava na hora
 * (ADR-025). Ao fechar ou recarregar, a página não espera uma gravação
 * assíncrona; o que ainda não chegou à pasta do Space fica aqui e volta na
 * próxima abertura. `null` quando o navegador não oferece `localStorage`.
 */
function localStorageJournal(): RecoveryJournal | undefined {
  let storage: Storage;
  try {
    storage = window.localStorage;
    storage.getItem("morphea:teste");
  } catch {
    return undefined;
  }
  const key = (k: string) => `morphea:diario:${k}`;
  return {
    read: (k) => {
      const text = storage.getItem(key(k));
      if (!text) return null;
      return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    },
    write: (k, data) => {
      let text = "";
      for (let i = 0; i < data.length; i += 0x8000) text += String.fromCharCode(...data.subarray(i, i + 0x8000));
      storage.setItem(key(k), btoa(text));
    },
    remove: (k) => storage.removeItem(key(k)),
  };
}

/** Dentro de outra página (iframe), o navegador bloqueia o seletor de pastas. */
const folderAccess = supportsFolderAccess() && window.self === window.top;

export const webPlatform: Platform = {
  id: "web",
  userStore,
  cacheStore,
  recoveryJournal: localStorageJournal(),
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
    // O navegador não espera uma gravação assíncrona. O que falta vai para o
    // diário, que é síncrono; só se ele falhar a página pede confirmação para sair.
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!guard.hasUnsaved()) return;
      const safe = guard.journal();
      void guard.flush().catch(() => undefined);
      if (!safe) event.preventDefault();
    };
    // Celular e aba em segundo plano podem fechar sem beforeunload: guarda ao esconder.
    const onHide = () => {
      if (document.visibilityState === "hidden" && guard.hasUnsaved()) guard.journal();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
    };
  },
};
