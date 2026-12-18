import {
  MemorySpaceStore,
  registerAppearanceSettings,
  Settings,
  SettingsFile,
  USER_SETTINGS_PATH,
  type SpaceStore,
} from "@morphea/core";
import { PluginHost, type Workspace } from "@morphea/plugin-api";
import { AppearanceController } from "@morphea/shell";
import { BrowserSpaceStore } from "@morphea/store-web";
import { BUILT_IN_PLUGINS } from "./plugins";

export interface App {
  readonly settings: Settings;
  readonly appearance: AppearanceController;
  readonly host: PluginHost;
  /** Onde ficam as configurações do usuário; `null` quando o navegador não guarda nada. */
  readonly userStorage: "browser" | null;
  /** O Workbench ativo informa o editor e os avisos; antes disso, avisos vão para o console. */
  bindWorkspace(workspace: Workspace | null): void;
}

/** Pasta das configurações do usuário no armazenamento privado do navegador. */
async function userStore(): Promise<SpaceStore | null> {
  try {
    const root = await navigator.storage.getDirectory();
    return new BrowserSpaceStore(await root.getDirectoryHandle("morphea-user", { create: true }));
  } catch {
    // Prévia em iframe, navegação privada antiga: segue sem guardar configurações.
    return null;
  }
}

export async function boot(): Promise<App> {
  const settings = new Settings();
  registerAppearanceSettings(settings);

  const store = await userStore();
  await SettingsFile.open(settings, "user", store ?? new MemorySpaceStore(), USER_SETTINGS_PATH);

  // A aparência entra antes da primeira tela, sem piscar no tema errado.
  const appearance = new AppearanceController(settings);
  appearance.start();

  let current: Workspace | null = null;
  const workspace: Workspace = {
    activeEditor: () => current?.activeEditor(),
    notify: (message, kind) => (current ? current.notify(message, kind) : console.info(message)),
  };
  const host = new PluginHost({ settings, workspace });
  for (const plugin of BUILT_IN_PLUGINS) await host.add(plugin, { builtIn: true });

  return {
    settings,
    appearance,
    host,
    userStorage: store ? "browser" : null,
    bindWorkspace: (w) => {
      current = w;
    },
  };
}
