import type { SettingsBackup, SpaceStore } from "@morphea/core";

/**
 * Layout salvo por Space (ADR-013): abas, divisões, painéis e larguras ficam
 * em `.morphea/workspace.json`, como o `workspace.json` de um cofre do Obsidian.
 * Trocar de Space restaura o layout daquele Space.
 */
export const WORKSPACE_PATH = ".morphea/workspace.json";

export interface WorkspaceFile {
  readonly version: 1;
  /** `DockviewApi.toJSON()`. */
  readonly layout: unknown;
  readonly sidebar: { readonly visible: boolean; readonly width: number };
  readonly rightVisible: boolean;
  readonly expanded: readonly string[];
}

export type LayoutBackup = { readonly journal: SettingsBackup; readonly key: string };

/**
 * Lê o layout. A cópia síncrona, quando existe, é mais recente que o arquivo:
 * ela só fica lá enquanto uma gravação não terminou.
 */
export async function readWorkspaceFile(files: SpaceStore, backup?: LayoutBackup): Promise<WorkspaceFile | null> {
  const fromBackup = readBackup(backup);
  if (fromBackup) return fromBackup;
  try {
    return parse(await files.read(WORKSPACE_PATH));
  } catch {
    return null;
  }
}

function readBackup(backup?: LayoutBackup): WorkspaceFile | null {
  if (!backup) return null;
  try {
    return parse(backup.journal.read(backup.key));
  } catch {
    return null;
  }
}

function parse(bytes: Uint8Array | null): WorkspaceFile | null {
  try {
    if (!bytes || bytes.length === 0) return null;
    const data = JSON.parse(new TextDecoder().decode(bytes)) as Partial<WorkspaceFile>;
    if (data.version !== 1 || typeof data.sidebar !== "object" || data.sidebar === null) return null;
    return {
      version: 1,
      layout: data.layout ?? null,
      sidebar: {
        visible: data.sidebar.visible !== false,
        width: typeof data.sidebar.width === "number" ? data.sidebar.width : 260,
      },
      rightVisible: data.rightVisible === true,
      expanded: Array.isArray(data.expanded) ? data.expanded.filter((x): x is string => typeof x === "string") : [],
    };
  } catch {
    // Layout ilegível não impede abrir o Space: começa do zero.
    return null;
  }
}

export function serializeWorkspace(data: WorkspaceFile): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(data, null, 2)}\n`);
}

export async function writeWorkspaceFile(files: SpaceStore, data: WorkspaceFile): Promise<void> {
  await files.write(WORKSPACE_PATH, serializeWorkspace(data));
}
