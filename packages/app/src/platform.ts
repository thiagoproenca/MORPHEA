import type { SpaceStore, Unsubscribe } from "@morphea/core";
import type { RecoveryJournal } from "@morphea/store-yjs";

/** Onde fica um Space: a pasta do disco ou o armazenamento do navegador. */
export type SpaceKind = "disk" | "browser";

/** Um Space que o app sabe abrir: os arquivos dele e como lembrar dele depois. */
export interface SpaceLocation {
  readonly files: SpaceStore;
  /** Nome da pasta; vale enquanto o Space não tiver nome próprio. */
  readonly folderName: string;
  readonly kind: SpaceKind;
  /** Põe o Space na lista de recentes. */
  remember(spaceId: string, name: string): Promise<void>;
}

export interface RecentSpace {
  readonly key: string;
  readonly name: string;
  readonly kind: SpaceKind;
  /** Texto extra na lista, como o caminho da pasta no desktop. */
  readonly detail?: string;
}

/**
 * O que muda entre a versão web e o desktop. O resto do app (escolha de Space,
 * Workbench, plugins, configurações) é o mesmo nos dois.
 */
export interface Platform {
  readonly id: "web" | "desktop";
  /** Pasta das configurações do usuário; `null` quando nada pode ser guardado. */
  userStore(): Promise<SpaceStore | null>;
  /**
   * Pasta de cache do app (ADR-044): o que pode ser refeito, como o índice de
   * cada Space. Fica fora dos Spaces. Sem ela, nada é guardado em cache.
   */
  cacheStore?(): Promise<SpaceStore | null>;
  /**
   * Diário de recuperação síncrono (ADR-025). Só a web precisa: lá a página
   * fecha sem esperar a gravação. No desktop, fechar a janela espera.
   */
  readonly recoveryJournal?: RecoveryJournal;
  /** Atalhos trocados nesta plataforma (na web, os que o navegador reserva). */
  readonly keybindingOverrides?: Readonly<Record<string, string | null>>;
  /** Escolher uma pasta do disco como Space; `null` onde não existe. */
  readonly pickFolder: (() => Promise<SpaceLocation | null>) | null;
  /** Criar um Space no armazenamento do navegador; `null` onde não existe. */
  readonly createInBrowser: ((name: string) => Promise<SpaceLocation>) | null;
  /** Pergunta de sim ou não; no desktop, a caixa de diálogo do sistema. */
  confirm(message: string): Promise<boolean>;
  recent(): Promise<RecentSpace[]>;
  /** Abre um recente. `null` se a pasta sumiu ou o usuário não deu acesso. */
  reopen(recent: RecentSpace): Promise<SpaceLocation | null>;
  forget(key: string): Promise<void>;
  /**
   * Protege o fechamento da janela. No desktop, fechar espera `flush`; na web
   * o navegador não espera uma gravação, então começa a gravar e pede
   * confirmação para sair quando há algo pendente.
   */
  onClose(guard: CloseGuard): Unsubscribe;
  /**
   * Entrega um arquivo gerado pelo app (a exportação do Space). Sem esta
   * função, o navegador baixa o arquivo. Devolve false se a pessoa cancelou.
   */
  readonly saveFile?: (name: string, data: Uint8Array, mimeType: string) => Promise<boolean>;
  /** Abre um endereço no navegador do sistema. Sem esta função, uma aba nova. */
  readonly openExternal?: (url: string) => void;
}

export interface CloseGuard {
  /** true se há edições ainda não gravadas. */
  hasUnsaved(): boolean;
  flush(): Promise<void>;
  /**
   * Guarda agora, de forma síncrona, o que ainda não foi gravado, no diário
   * de recuperação. Devolve false se não há diário ou algo não coube.
   */
  journal(): boolean;
}
