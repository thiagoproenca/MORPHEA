import {
  loadCssSnippets,
  MemorySpaceStore,
  SettingsFile,
  SPACE_SETTINGS_PATH,
  ulid,
  type SpaceStore,
} from "@morphea/core";
import type { SpaceSession } from "@morphea/shell";
import {
  BrowserSpaceStore,
  openBrowserStorageFolder,
  pickSpaceFolder,
  requestPersistentStorage,
  requestWriteAccess,
  SpaceFolderRegistry,
  type RememberedFolder,
} from "@morphea/store-web";
import { TEXT_KEY } from "@morphea/plugin-text";
import { openSpace, SpaceError, type YjsSpace } from "@morphea/store-yjs";
import type { App } from "./boot";
import { seedDemo } from "./demo";

/** Um Space aberto: a sessão para o shell e o que é preciso para fechá-lo. */
export interface OpenSpace {
  readonly session: SpaceSession;
  readonly kind: "disk" | "browser" | "demo";
  close(): Promise<void>;
}

export const registry = new SpaceFolderRegistry();

function sessionFrom(space: YjsSpace, files: SpaceStore, folderName: string): SpaceSession {
  return {
    id: space.id,
    get name() {
      return space.name ?? folderName;
    },
    get color() {
      return space.color;
    },
    tree: space.tree,
    files,
    get saveState() {
      return space.saveState;
    },
    get saveError() {
      return space.saveError;
    },
    onSaveState: (listener) => space.onSaveState(listener),
    openDocument: (id) => space.openDocument(id),
    flush: () => space.flush(),
  };
}

/** Configurações e snippets do Space entram junto com ele e saem ao fechar. */
async function attach(app: App, space: YjsSpace, files: SpaceStore, folderName: string, kind: OpenSpace["kind"]): Promise<OpenSpace> {
  const settingsFile = await SettingsFile.open(app.settings, "space", files, SPACE_SETTINGS_PATH);
  const applySnippets = async () => {
    const snippets = await loadCssSnippets(files, app.settings.get<string[]>("appearance.cssSnippets"));
    app.appearance.setSnippets(snippets.map((s) => s.css).filter(Boolean));
  };
  await applySnippets();
  const stopSnippets = app.settings.watch(["appearance.cssSnippets"], () => void applySnippets());
  await app.host.sync();
  return {
    session: sessionFrom(space, files, folderName),
    kind,
    async close() {
      stopSnippets();
      app.appearance.setSnippets([]);
      await settingsFile.close();
      app.settings.loadLayer("space", {});
      await space.close();
    },
  };
}

/**
 * Abre uma pasta do disco (Chrome e Edge). Se a pasta ainda não é um Space,
 * `confirmCreate` decide se ela vira um. Devolve `null` se o usuário desistir.
 */
export async function openDiskFolder(app: App, confirmCreate: (name: string) => Promise<boolean>): Promise<OpenSpace | null> {
  const handle = await pickSpaceFolder();
  if (!handle) return null;
  return openHandle(app, handle, "disk", confirmCreate);
}

/** Reabre um Space recente. No disco, pede de novo a permissão de escrita (precisa de um clique). */
export async function reopen(app: App, folder: RememberedFolder): Promise<OpenSpace | null> {
  if ((await requestWriteAccess(folder.handle)) !== "granted") return null;
  return openHandle(app, folder.handle, folder.kind, async () => false);
}

async function openHandle(
  app: App,
  handle: FileSystemDirectoryHandle,
  kind: "disk" | "browser",
  confirmCreate: (name: string) => Promise<boolean>,
): Promise<OpenSpace | null> {
  const files = new BrowserSpaceStore(handle);
  let space: YjsSpace;
  try {
    space = await openSpace(files);
  } catch (error) {
    if (!(error instanceof SpaceError && error.code === "not-found")) throw error;
    if (!(await confirmCreate(handle.name))) return null;
    space = await openSpace(files, { create: true });
  }
  await registry.remember(space.id, handle, { name: space.name ?? handle.name, kind });
  return attach(app, space, files, handle.name, kind);
}

/** Cria um Space novo no armazenamento do navegador (qualquer navegador). */
export async function createBrowserSpace(app: App, name: string): Promise<OpenSpace> {
  void requestPersistentStorage();
  const key = ulid();
  const handle = await openBrowserStorageFolder(key);
  const files = new BrowserSpaceStore(handle);
  const space = await openSpace(files, { create: true, tree: { newId: ulid } });
  space.setIdentity({ name });
  await space.flush();
  await registry.remember(space.id, handle, { name, kind: "browser" });
  return attach(app, space, files, name, "browser");
}

/** Demonstração em memória: nada é salvo; serve para conhecer a interface. */
export async function openDemo(app: App): Promise<OpenSpace> {
  const files = new MemorySpaceStore();
  const space = await openSpace(files, { create: true });
  space.setIdentity({ name: "Demonstração", color: "#2f9e6b" });
  const content = seedDemo(space.tree, app.host);
  for (const [id, text] of content) {
    const handle = await space.openDocument(id);
    handle.doc.getText(TEXT_KEY).insert(0, text);
    await handle.release();
  }
  await space.flush();
  return attach(app, space, files, "Demonstração", "demo");
}
