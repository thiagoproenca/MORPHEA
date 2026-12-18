import type { PluginDefinition } from "@morphea/plugin-api";
import today from "@morphea/plugin-today";

/** Plugins que vêm com o app. Rodam sempre, mesmo no modo restrito. */
export const BUILT_IN_PLUGINS: readonly PluginDefinition[] = [today];
