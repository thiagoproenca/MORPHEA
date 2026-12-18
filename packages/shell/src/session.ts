import type { SaveEvents, SaveState, SpaceStore, SpaceTree, Unsubscribe } from "@morphea/core";
import type { Y } from "@morphea/plugin-api";

/**
 * O Space aberto, do ponto de vista do shell. O app monta esta sessão a partir
 * do armazenamento (`store-yjs` + `store-web` ou `store-fs`); o shell não
 * conhece nenhum dos dois (regra de fronteira).
 */
export interface SpaceSession {
  readonly id: string;
  readonly name: string;
  /** Cor de destaque do Space; `null` usa a cor de destaque das configurações. */
  readonly color: string | null;
  readonly tree: SpaceTree;
  /** Arquivos da pasta do Space, para `.morphea/workspace.json` e afins. */
  readonly files: SpaceStore;
  readonly saveState: SaveState;
  readonly saveError?: unknown;
  onSaveState(listener: (payload: SaveEvents["save.state"]) => void): Unsubscribe;
  openDocument(id: string): Promise<{ readonly doc: Y.Doc; release(): Promise<void> }>;
  flush(): Promise<void>;
}
