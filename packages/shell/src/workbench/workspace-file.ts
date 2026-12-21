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
  /** Lateral esquerda: aberta, largura e vista ativa. */
  readonly sidebar: { readonly visible: boolean; readonly width: number; readonly view?: string };
  readonly rightVisible: boolean;
  /** Lateral direita: largura e vista ativa (ADR-036). Arquivos antigos não têm. */
  readonly right?: { readonly width: number; readonly view: string };
  readonly expanded: readonly string[];
  /** Usados por último, para a paleta. Arquivos antigos não têm. */
  readonly recent?: { readonly documents: readonly string[]; readonly commands: readonly string[] };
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
    const data = JSON.parse(new TextDecoder().decode(bytes)) as Partial<WorkspaceFile> & {
      sidebar?: { visible?: unknown; width?: unknown; view?: unknown };
      right?: { width?: unknown; view?: unknown };
      recent?: { documents?: unknown; commands?: unknown };
    };
    const strings = (value: unknown): string[] =>
      Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : [];
    if (data.version !== 1 || typeof data.sidebar !== "object" || data.sidebar === null) return null;
    return {
      version: 1,
      layout: data.layout ?? null,
      sidebar: {
        visible: data.sidebar.visible !== false,
        width: typeof data.sidebar.width === "number" ? data.sidebar.width : 260,
        ...(typeof data.sidebar.view === "string" ? { view: data.sidebar.view } : {}),
      },
      rightVisible: data.rightVisible === true,
      ...(typeof data.right === "object" && data.right !== null
        ? {
            right: {
              width: typeof data.right.width === "number" ? data.right.width : 260,
              view: typeof data.right.view === "string" ? data.right.view : "",
            },
          }
        : {}),
      expanded: strings(data.expanded),
      ...(typeof data.recent === "object" && data.recent !== null
        ? { recent: { documents: strings(data.recent.documents), commands: strings(data.recent.commands) } }
        : {}),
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
