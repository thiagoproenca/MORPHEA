import { LAYOUT_SETTINGS, MemorySpaceStore, registerAppearanceSettings, Settings, SettingsFile, USER_SETTINGS_PATH } from "@morphea/core";
import { PluginHost, type Workspace } from "@morphea/plugin-api";
import { AppearanceController } from "@morphea/shell";
import type { Platform } from "./platform";
import { BUILT_IN_PLUGINS } from "./plugins";

export interface App {
  readonly settings: Settings;
  readonly appearance: AppearanceController;
  readonly host: PluginHost;
  readonly platform: Platform;
  /** Configurações do usuário no disco; fechar a janela espera as gravações dela. */
  readonly userSettings: SettingsFile;
  /** false quando nada pode ser guardado (ex.: prévia dentro de outra página). */
  readonly canPersist: boolean;
  /** O Workbench ativo informa o editor e os avisos; antes disso, avisos vão para o console. */
  bindWorkspace(workspace: Workspace | null): void;
}

export async function boot(platform: Platform): Promise<App> {
  const settings = new Settings();
  registerAppearanceSettings(settings);
  // Disposição da janela (ADR-036): registrada antes de ler as configurações do usuário.
  for (const definition of LAYOUT_SETTINGS) settings.register(definition);

  const store = await platform.userStore().catch(() => null);
  const journal = platform.recoveryJournal;
  const userSettings = await SettingsFile.open(
    settings,
    "user",
    store ?? new MemorySpaceStore(),
    USER_SETTINGS_PATH,
    journal ? { backup: { journal, key: "configuracoes/usuario" } } : {},
  );

  // A aparência entra antes da primeira tela, sem piscar no tema errado.
  const appearance = new AppearanceController(settings);
  appearance.start();

  let current: Workspace | null = null;
  const workspace: Workspace = {
    activeEditor: () => current?.activeEditor(),
    notify: (message, kind) => (current ? current.notify(message, kind) : console.info(message)),
    // Sem Space aberto não há documentos; com um, vale o Workbench dele.
    documents: () => current?.documents() ?? [],
    resolveLink: (link) => current?.resolveLink(link) ?? { status: "missing", name: link.name },
    followLink: (link, from) => current?.followLink(link, from) ?? Promise.resolve(null),
    onDocumentsChange: (listener) => current?.onDocumentsChange(listener) ?? (() => undefined),
  };
  const host = new PluginHost({ settings, workspace });
  for (const plugin of BUILT_IN_PLUGINS) await host.add(plugin, { builtIn: true });

  return {
    settings,
    appearance,
    host,
    platform,
    userSettings,
    canPersist: store !== null,
    bindWorkspace: (w) => {
      current = w;
    },
  };
}
