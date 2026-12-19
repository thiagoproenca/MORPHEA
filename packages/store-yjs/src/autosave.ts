import { EventBus, type SaveEvents, type SaveState, type SpaceStore } from "@morphea/core";

export interface AutoSaveOptions {
  /** Espera depois da última edição. Padrão: 500 ms (Arquitetura > Salvamento). */
  delay?: number;
  /**
   * Espera máxima desde a primeira edição não salva. Sem ela, quem digita sem
   * parar adiaria o salvamento para sempre. Padrão: 5 s (ADR-019).
   */
  maxDelay?: number;
  /** Primeira espera depois de uma falha; dobra a cada nova falha. Padrão: 1 s. */
  retryDelay?: number;
  /** Teto da espera entre tentativas. Padrão: 30 s. */
  maxRetryDelay?: number;
}

interface Entry {
  /** Gera o conteúdo atual do arquivo. */
  snapshot: () => Uint8Array;
  dirty: boolean;
  /** Gravação em andamento: ainda não está no armazenamento. */
  saving: boolean;
}

/**
 * Salvamento automático de um Space.
 *
 * Cada arquivo (`space.yjs`, `docs/<id>.yjs`) é registrado com uma função que
 * gera seu conteúdo. `markDirty` agenda a gravação; uma rodada de salvamento
 * grava todos os arquivos sujos, um de cada vez, sempre o conteúdo inteiro.
 * Só uma rodada roda por vez, então duas gravações do mesmo arquivo nunca se
 * cruzam e a mais antiga nunca sobrescreve a mais nova.
 *
 * O estado só vira "saved" depois que `SpaceStore.write` resolve para todos
 * os arquivos (RNF-REL-001). Edições feitas durante uma gravação deixam o
 * arquivo sujo de novo e entram na rodada seguinte.
 */
export class AutoSaver {
  readonly events = new EventBus<SaveEvents>();
  private readonly entries = new Map<string, Entry>();
  private readonly delay: number;
  private readonly maxDelay: number;
  private readonly retryDelay: number;
  private readonly maxRetryDelay: number;

  private timer: ReturnType<typeof setTimeout> | null = null;
  private firstDirtyAt: number | null = null;
  private running: Promise<void> | null = null;
  private rerun = false;
  private failures = 0;
  private lastError: unknown = undefined;
  private _state: SaveState = "saved";
  private closed = false;

  constructor(
    private readonly store: SpaceStore,
    options: AutoSaveOptions = {},
  ) {
    this.delay = options.delay ?? 500;
    this.maxDelay = Math.max(options.maxDelay ?? 5000, this.delay);
    this.retryDelay = options.retryDelay ?? 1000;
    this.maxRetryDelay = options.maxRetryDelay ?? 30_000;
  }

  get state(): SaveState {
    return this._state;
  }

  /** Erro da última falha, enquanto o estado for "error". */
  get error(): unknown {
    return this._state === "error" ? this.lastError : undefined;
  }

  register(path: string, snapshot: () => Uint8Array): void {
    if (this.entries.has(path)) throw new Error(`Arquivo já registrado no salvamento: ${path}`);
    this.entries.set(path, { snapshot, dirty: false, saving: false });
  }

  /** Para de acompanhar o arquivo. Chame `flush` antes se houver edições a gravar. */
  unregister(path: string): void {
    this.entries.delete(path);
    this.updateState();
  }

  /**
   * Arquivos com edições que ainda não chegaram ao armazenamento: sujos ou
   * com a gravação em andamento. É o que o diário de recuperação precisa guardar.
   */
  unsaved(): { path: string; snapshot: () => Uint8Array }[] {
    return [...this.entries]
      .filter(([, e]) => e.dirty || e.saving)
      .map(([path, e]) => ({ path, snapshot: e.snapshot }));
  }

  /** Chamado depois de cada arquivo gravado com sucesso. */
  onSaved: ((path: string) => void) | null = null;

  isDirty(path: string): boolean {
    return this.entries.get(path)?.dirty ?? false;
  }

  markDirty(path: string): void {
    if (this.closed) return;
    const entry = this.entries.get(path);
    if (!entry) throw new Error(`Arquivo não registrado no salvamento: ${path}`);
    entry.dirty = true;
    const now = Date.now();
    this.firstDirtyAt ??= now;
    // Depois de uma falha, o próximo salvamento segue o recuo de tentativas.
    if (this.failures === 0) this.schedule(Math.min(now + this.delay, this.firstDirtyAt + this.maxDelay) - now);
    this.updateState();
  }

  /**
   * Grava agora tudo o que estiver sujo e espera terminar. Rejeita se alguma
   * gravação falhar (o salvamento automático continua tentando depois).
   */
  async flush(): Promise<void> {
    this.clearTimer();
    if (this.running) {
      this.rerun = false;
      await this.running.catch(() => undefined);
    }
    if ([...this.entries.values()].some((e) => e.dirty)) await this.run();
    if (this._state === "error") throw this.lastError;
  }

  /** Grava o que falta e para de agendar. */
  async close(): Promise<void> {
    try {
      await this.flush();
    } finally {
      this.closed = true;
      this.clearTimer();
    }
  }

  private schedule(wait: number): void {
    this.clearTimer();
    this.timer = setTimeout(
      () => {
        this.timer = null;
        void this.run().catch(() => undefined);
      },
      Math.max(0, wait),
    );
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private run(): Promise<void> {
    if (this.running) {
      this.rerun = true;
      return this.running;
    }
    const round = this.saveRound().finally(() => {
      this.running = null;
      this.updateState();
      if (this.rerun && !this.closed) {
        this.rerun = false;
        void this.run().catch(() => undefined);
      }
    });
    this.running = round;
    this.updateState();
    return round;
  }

  private async saveRound(): Promise<void> {
    this.firstDirtyAt = null;
    let failure: { error: unknown } | null = null;
    for (const [path, entry] of [...this.entries]) {
      if (!entry.dirty) continue;
      // Limpa antes de gerar o conteúdo: edições feitas durante a gravação sujam de novo.
      entry.dirty = false;
      entry.saving = true;
      try {
        await this.store.write(path, entry.snapshot());
        entry.saving = false;
        this.onSaved?.(path);
      } catch (error) {
        entry.saving = false;
        entry.dirty = true;
        failure ??= { error };
      }
    }
    if (failure) {
      this.failures++;
      this.lastError = failure.error;
      this.firstDirtyAt = Date.now();
      if (!this.closed) {
        this.schedule(Math.min(this.retryDelay * 2 ** (this.failures - 1), this.maxRetryDelay));
      }
      throw failure.error;
    }
    this.failures = 0;
    this.lastError = undefined;
    // Edições durante a rodada já agendaram (ou vão agendar) a próxima pelo markDirty.
  }

  private updateState(): void {
    const dirty = [...this.entries.values()].some((e) => e.dirty);
    let next: SaveState;
    if (this.failures > 0 && dirty) next = "error";
    else if (this.running) next = "saving";
    else if (dirty) next = "pending";
    else next = "saved";
    if (next === this._state) return;
    this._state = next;
    this.events.emit("save.state", next === "error" ? { state: next, error: this.lastError } : { state: next });
  }
}
