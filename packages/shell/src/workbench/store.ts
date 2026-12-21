/** Estado da interface que não é do Space nem das configurações. */
export interface UiState {
  sidebarVisible: boolean;
  sidebarWidth: number;
  rightVisible: boolean;
  rightWidth: number;
  focusMode: boolean;
  /** Vista ativa no painel lateral esquerdo. */
  leftView: string;
  /** Vista ativa no painel lateral direito. */
  rightView: string;
  /** Configurações abertas (ADR-039), na seção indicada. */
  settings: { section: string } | null;
  /** Muda a cada pedido de foco no campo da Busca (Ctrl+Shift+F). */
  searchFocus: number;
  /** O que está escrito na Busca; continua ao trocar de vista. */
  searchQuery: string;
  /** Abas (IDs dos painéis) mostrando a visão Markdown no lugar do editor. */
  markdownPanels: readonly string[];
  /** Documento da aba ativa, para o painel direito. */
  activeDoc: string | null;
  /** Painel de Metadados recolhido (vale para todas as abas). */
  metadataCollapsed: boolean;
  /** Documentos abertos por último, o mais recente primeiro (como o `lastOpenFiles` do Obsidian). */
  recentDocs: readonly string[];
  /** Comandos rodados pela paleta por último, o mais recente primeiro. */
  recentCommands: readonly string[];
  /** Paleta aberta: arquivos (Ctrl+P) ou comandos (Ctrl+Shift+P). */
  palette: null | { mode: "files" | "commands"; query: string };
  toasts: Toast[];
  confirm: null | ConfirmRequest;
  /** Pastas e projetos abertos no explorador. */
  expanded: ReadonlySet<string>;
}

export interface Toast {
  readonly id: number;
  readonly message: string;
  readonly kind: "info" | "error";
  /** Botão no aviso, como "Desfazer". */
  readonly action?: ToastAction;
}

export interface ToastAction {
  readonly label: string;
  run(): void;
}

export interface ConfirmRequest {
  readonly title: string;
  readonly message: string;
  readonly confirmLabel: string;
  /** Rótulo do botão de recusar. Padrão: "Cancelar". */
  readonly cancelLabel?: string;
  readonly danger?: boolean;
  resolve(ok: boolean): void;
}

export const SIDEBAR_MIN = 180;
export const SIDEBAR_MAX = 560;

export function initialUiState(): UiState {
  const narrow = typeof window !== "undefined" && window.innerWidth < 900;
  return {
    sidebarVisible: !narrow,
    sidebarWidth: 260,
    rightVisible: false,
    rightWidth: 260,
    focusMode: false,
    leftView: "workbench.explorer",
    rightView: "",
    settings: null,
    searchFocus: 0,
    searchQuery: "",
    markdownPanels: [],
    activeDoc: null,
    metadataCollapsed: false,
    recentDocs: [],
    recentCommands: [],
    palette: null,
    toasts: [],
    confirm: null,
    expanded: new Set(),
  };
}

export const MAX_RECENT_DOCS = 20;
export const MAX_RECENT_COMMANDS = 8;

/** Põe `id` no começo da lista, sem repetir, até `max` itens. */
export function pushRecent(list: readonly string[], id: string, max: number): readonly string[] {
  if (list[0] === id) return list;
  return [id, ...list.filter((x) => x !== id)].slice(0, max);
}

/** Armazém mínimo com assinatura, para `useSyncExternalStore`. */
export class UiStore {
  private state: UiState;
  private readonly listeners = new Set<() => void>();
  private toastId = 0;

  constructor(initial: UiState = initialUiState()) {
    this.state = initial;
  }

  get = (): UiState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  update(patch: Partial<UiState> | ((s: UiState) => Partial<UiState>)): void {
    const next = typeof patch === "function" ? patch(this.state) : patch;
    this.state = { ...this.state, ...next };
    for (const l of [...this.listeners]) l();
  }

  toast(message: string, kind: Toast["kind"] = "info", action?: ToastAction): void {
    const toast: Toast = { id: ++this.toastId, message, kind, ...(action ? { action } : {}) };
    this.update((s) => ({ toasts: [...s.toasts, toast].slice(-4) }));
    // Com botão, o aviso fica mais tempo para dar tempo de usar.
    const ms = kind === "error" || action ? 8000 : 4000;
    setTimeout(() => this.dismiss(toast.id), ms);
  }

  dismiss(id: number): void {
    this.update((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  }

  confirm(request: Omit<ConfirmRequest, "resolve">): Promise<boolean> {
    return new Promise((resolve) => {
      this.update({
        confirm: {
          ...request,
          resolve: (ok) => {
            this.update({ confirm: null });
            resolve(ok);
          },
        },
      });
    });
  }

  toggleExpanded(id: string, open?: boolean): void {
    this.update((s) => {
      const expanded = new Set(s.expanded);
      const willOpen = open ?? !expanded.has(id);
      if (willOpen) expanded.add(id);
      else expanded.delete(id);
      return { expanded };
    });
  }
}
