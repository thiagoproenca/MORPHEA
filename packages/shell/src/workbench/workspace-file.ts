import type { SpaceStore } from "@morphea/core";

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

export async function readWorkspaceFile(files: SpaceStore): Promise<WorkspaceFile | null> {
  try {
    const bytes = await files.read(WORKSPACE_PATH);
    if (!bytes) return null;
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

export async function writeWorkspaceFile(files: SpaceStore, data: WorkspaceFile): Promise<void> {
  await files.write(WORKSPACE_PATH, new TextEncoder().encode(`${JSON.stringify(data, null, 2)}\n`));
}
