import type { SaveEvents, SaveState, SettingsBackup, SpaceStore, SpaceTree, Unsubscribe } from "@morphea/core";
import type { Y } from "@morphea/plugin-api";
import type { IndexCacheFile } from "./knowledge/index-cache";

/**
 * O Space aberto, do ponto de vista do shell. O app monta esta sessão a partir
 * do armazenamento (`store-yjs` + `store-web` ou `store-fs`); o shell não
 * conhece nenhum dos dois (regra de fronteira).
 */
/** Bytes dos anexos, guardados por hash na pasta do Space (ADR-040). */
export interface SessionAssets {
  /** Guarda e devolve a referência "asset:<hash>". Falha acima do limite, com mensagem para a pessoa. */
  put(bytes: Uint8Array, name: string, mime: string): Promise<string>;
  read(hash: string): Promise<Uint8Array | null>;
  info(hash: string): { readonly name: string; readonly mime: string; readonly size: number } | null;
}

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
  /**
   * O documento como está gravado, sem abrir (para o índice, ADR-044): hash
   * dos bytes e leitura num `Y.Doc` avulso. `null` quando só `openDocument`
   * dá o conteúdo certo (aberto, ou com cópia no diário de recuperação).
   */
  peekDocument?(id: string): Promise<{ readonly hash: string; load(): Y.Doc } | null>;
  /** Arquivo do cache do índice deste Space, no app e fora da pasta (ADR-044). */
  readonly indexCache?: IndexCacheFile;
  /** Anexos e arquivos do Space (ADR-040). Ausente, o Space não aceita anexos. */
  readonly assets?: SessionAssets;
  flush(): Promise<void>;
  /**
   * O shell registra aqui o que ele mesmo grava (o layout), para o app
   * esperar ao fechar a janela e guardar no diário na web (ADR-025).
   */
  addCloseHook?(hook: CloseHook): Unsubscribe;
  /** Cópia síncrona do layout, na web; vale mais que o arquivo enquanto existir. */
  readonly layoutBackup?: { readonly journal: SettingsBackup; readonly key: string };
}

export interface CloseHook {
  /** Há algo pedido e ainda não gravado. */
  pending(): boolean;
  /** Grava agora. */
  flush(): Promise<void>;
  /** Guarda agora, de forma síncrona, na cópia de segurança. */
  journal(): void;
}
