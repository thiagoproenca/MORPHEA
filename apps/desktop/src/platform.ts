import type { Platform, RecentSpace, SpaceLocation } from "@morphea/app";
import type { SpaceStore } from "@morphea/core";
import { FsSpaceStore, tauriFileSystem } from "@morphea/store-fs";
import { appCacheDir, appConfigDir } from "@tauri-apps/api/path";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";

const fs = tauriFileSystem();
const RECENT_PATH = "recent.json";
const MAX_RECENT = 20;

interface RecentEntry {
  readonly path: string;
  readonly name: string;
  readonly lastOpenedAt: number;
}

/** Pasta de configurações do app (no Windows, %APPDATA%\io.github.thiagoproenca.morphea). */
let userStorePromise: Promise<SpaceStore> | null = null;
function userStore(): Promise<SpaceStore> {
  userStorePromise ??= appConfigDir().then((dir) => new FsSpaceStore(dir, fs));
  return userStorePromise;
}

/** Cache do app (índices dos Spaces, ADR-044): no Windows, na pasta Local de AppData, que não acompanha o perfil móvel. */
let cacheStorePromise: Promise<SpaceStore> | null = null;
function cacheStore(): Promise<SpaceStore> {
  cacheStorePromise ??= appCacheDir().then((dir) => new FsSpaceStore(dir, fs));
  return cacheStorePromise;
}

async function readRecent(): Promise<RecentEntry[]> {
  const bytes = await (await userStore()).read(RECENT_PATH);
  if (!bytes) return [];
  try {
    const data = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    return Array.isArray(data)
      ? data.filter((e): e is RecentEntry => typeof e?.path === "string" && typeof e?.name === "string")
      : [];
  } catch {
    // Lista ilegível não impede abrir o app; ela é refeita na próxima abertura de Space.
    return [];
  }
}

async function writeRecent(entries: RecentEntry[]): Promise<void> {
  const text = `${JSON.stringify(entries.slice(0, MAX_RECENT), null, 2)}\n`;
  await (await userStore()).write(RECENT_PATH, new TextEncoder().encode(text));
}

/** Último trecho do caminho, com barras de Windows ou não. */
function folderName(path: string): string {
  return path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
}

function locationFor(path: string): SpaceLocation {
  return {
    files: new FsSpaceStore(path, fs),
    folderName: folderName(path),
    kind: "disk",
    remember: async (_spaceId, name) => {
      const others = (await readRecent()).filter((e) => e.path !== path);
      await writeRecent([{ path, name, lastOpenedAt: Date.now() }, ...others]);
    },
  };
}

export const desktopPlatform: Platform = {
  id: "desktop",
  userStore,
  cacheStore,
  pickFolder: async () => {
    // `recursive`: o Tauri passa a deixar o app ler e gravar a pasta escolhida e
    // tudo dentro dela; a autorização é lembrada entre aberturas.
    const path = await open({ directory: true, recursive: true, title: "Escolha a pasta do Space" });
    return typeof path === "string" ? locationFor(path) : null;
  },
  createInBrowser: null,
  openExternal: (url) => void openUrl(url),
  saveFile: async (name, data) => {
    // O caminho escolhido no diálogo passa a poder ser gravado pelo app.
    const path = await save({ defaultPath: name, title: "Salvar exportação" });
    if (!path) return false;
    await fs.writeFile(path, data);
    return true;
  },
  confirm: (message) => ask(message, { title: "MORPHÈA", kind: "info", okLabel: "Sim", cancelLabel: "Não" }),
  recent: async (): Promise<RecentSpace[]> =>
    (await readRecent())
      .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
      .map((e) => ({ key: e.path, name: e.name, kind: "disk", detail: e.path })),
  reopen: async (recent) => ((await fs.exists(recent.key).catch(() => false)) ? locationFor(recent.key) : null),
  forget: async (key) => writeRecent((await readRecent()).filter((e) => e.path !== key)),
  onClose: (guard) => {
    // A janela só fecha depois que tudo estiver gravado.
    const unlisten = getCurrentWindow().onCloseRequested(async (event) => {
      if (!guard.hasUnsaved()) return;
      try {
        await guard.flush();
      } catch {
        const close = await ask("Algumas edições não puderam ser gravadas. Fechar mesmo assim e perder essas edições?", {
          title: "MORPHÈA",
          kind: "warning",
          okLabel: "Fechar e perder",
          cancelLabel: "Continuar no app",
        });
        if (!close) event.preventDefault();
      }
    });
    return () => void unlisten.then((stop) => stop());
  },
};
