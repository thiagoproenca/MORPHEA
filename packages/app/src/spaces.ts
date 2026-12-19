import { loadCssSnippets, MemorySpaceStore, SettingsFile, SPACE_SETTINGS_PATH, type SpaceStore } from "@morphea/core";
import { TEXT_KEY } from "@morphea/plugin-text";
import type { SpaceSession } from "@morphea/shell";
import { openSpace, SpaceError, type YjsSpace } from "@morphea/store-yjs";
import type { App } from "./boot";
import { seedDemo } from "./demo";
import type { SpaceLocation } from "./platform";

/** Um Space aberto: a sessão para o shell e o que é preciso para fechá-lo. */
export interface OpenSpace {
  readonly session: SpaceSession;
  readonly kind: SpaceLocation["kind"] | "demo";
  /** Guarda no diário de recuperação o que ainda não foi gravado (ADR-025). */
  journal(): boolean;
  close(): Promise<void>;
}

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
    journal: () => space.writeJournal(),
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
 * Abre o Space de uma pasta. Se ela ainda não é um Space, `confirmCreate`
 * decide se vira um; devolve `null` se o usuário desistir. Uma pasta com
 * `space.yjs` ilegível nunca é recriada: o erro sobe.
 */
export async function openLocation(
  app: App,
  location: SpaceLocation,
  confirmCreate: (name: string) => Promise<boolean>,
  identity?: { name: string },
): Promise<OpenSpace | null> {
  const journal = app.platform.recoveryJournal;
  const options = journal ? { journal } : {};
  let space: YjsSpace;
  try {
    space = await openSpace(location.files, options);
  } catch (error) {
    if (!(error instanceof SpaceError && error.code === "not-found")) throw error;
    if (!identity && !(await confirmCreate(location.folderName))) return null;
    space = await openSpace(location.files, { ...options, create: true });
    if (identity) {
      space.setIdentity(identity);
      await space.flush();
    }
  }
  await location.remember(space.id, space.name ?? location.folderName);
  return attach(app, space, location.files, location.folderName, location.kind);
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
