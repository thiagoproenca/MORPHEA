import { loadCssSnippets, MemorySpaceStore, SettingsFile, SPACE_SETTINGS_PATH, type SpaceStore } from "@morphea/core";
import { TEXT_KEY } from "@morphea/plugin-text";
import type { CloseHook, SpaceSession } from "@morphea/shell";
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
  /** Há edições ou configurações do Space ainda não gravadas. */
  hasUnsaved(): boolean;
  /** Grava agora o Space e as configurações dele. */
  flush(): Promise<void>;
  close(): Promise<void>;
}

function sessionFrom(
  space: YjsSpace,
  files: SpaceStore,
  folderName: string,
  hooks: Set<CloseHook>,
  layoutBackup: SpaceSession["layoutBackup"],
  indexCache: SpaceSession["indexCache"],
): SpaceSession {
  return {
    addCloseHook: (hook) => {
      hooks.add(hook);
      return () => void hooks.delete(hook);
    },
    ...(layoutBackup ? { layoutBackup } : {}),
    ...(indexCache ? { indexCache } : {}),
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
    peekDocument: (id) => space.peekDocument(id),
    flush: () => space.flush(),
    assets: space.assets,
  };
}

/** Configurações e snippets do Space entram junto com ele e saem ao fechar. */
async function attach(app: App, space: YjsSpace, files: SpaceStore, folderName: string, kind: OpenSpace["kind"]): Promise<OpenSpace> {
  const journal = app.platform.recoveryJournal;
  const backedUp = journal && kind !== "demo" ? journal : null;
  const hooks = new Set<CloseHook>();
  const settingsFile = await SettingsFile.open(
    app.settings,
    "space",
    files,
    SPACE_SETTINGS_PATH,
    backedUp ? { backup: { journal: backedUp, key: `${space.id}/configuracoes` } } : {},
  );
  const applySnippets = async () => {
    const snippets = await loadCssSnippets(files, app.settings.get<string[]>("appearance.cssSnippets"));
    app.appearance.setSnippets(snippets.map((s) => s.css).filter(Boolean));
  };
  await applySnippets();
  const stopSnippets = app.settings.watch(["appearance.cssSnippets"], () => void applySnippets());
  await app.host.sync();
  return {
    session: sessionFrom(
      space,
      files,
      folderName,
      hooks,
      backedUp ? { journal: backedUp, key: `${space.id}/layout` } : undefined,
      kind === "demo" ? undefined : await indexCacheFor(app, space.id),
    ),
    kind,
    journal: () => {
      for (const hook of hooks) hook.journal();
      return space.writeJournal();
    },
    hasUnsaved: () => space.saveState !== "saved" || settingsFile.pending || [...hooks].some((h) => h.pending()),
    flush: async () => {
      await Promise.all([space.flush(), settingsFile.idle(), ...[...hooks].map((h) => h.flush())]);
    },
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
 * Arquivo do cache do índice de um Space (ADR-044), no cache do app: fora da
 * pasta, para não ir junto numa sincronização. Sem cache, abre lendo tudo.
 */
async function indexCacheFor(app: App, spaceId: string): Promise<SpaceSession["indexCache"]> {
  const store = await app.platform.cacheStore?.().catch(() => null);
  if (!store) return undefined;
  const path = `indices/${spaceId}.json`;
  return { read: () => store.read(path), write: (data) => store.write(path, data) };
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
  // O BlockNote só é baixado se houver Página para escrever.
  const pages = [...content.values()].some((c) => c.kind === "page") ? await import("@morphea/plugin-page/seed") : null;
  for (const [id, item] of content) {
    const handle = await space.openDocument(id);
    if (item.kind === "text") handle.doc.getText(TEXT_KEY).insert(0, item.text);
    else await pages?.writeMarkdown(handle.doc, item.markdown);
    await handle.release();
  }
  await space.flush();
  return attach(app, space, files, "Demonstração", "demo");
}
