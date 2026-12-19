import type { PluginDefinition } from "@morphea/plugin-api";
import page from "@morphea/plugin-page";
import text from "@morphea/plugin-text";
import today from "@morphea/plugin-today";

/** Plugins que vêm com o app. Rodam sempre, mesmo no modo restrito. */
export const BUILT_IN_PLUGINS: readonly PluginDefinition[] = [page, text, today];
