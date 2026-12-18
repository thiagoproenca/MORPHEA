import { MemorySpaceStore } from "@morphea/core";

interface Deferred {
  path: string;
  resolve: () => void;
  reject: (error: unknown) => void;
}

/**
 * Armazenamento em memória cujas gravações podem ser seguradas e liberadas
 * pelo teste, ou falhar sob comando. Permite ver o estado "Salvando".
 */
export class ControlledStore extends MemorySpaceStore {
  hold = false;
  failWith: unknown = null;
  readonly pending: Deferred[] = [];
  readonly writes: string[] = [];

  override async write(path: string, data: Uint8Array): Promise<void> {
    if (this.failWith !== null) throw this.failWith;
    if (this.hold) {
      await new Promise<void>((resolve, reject) => this.pending.push({ path, resolve, reject }));
    }
    await super.write(path, data);
    this.writes.push(path);
  }

  /** Libera a próxima gravação segurada. */
  release(): void {
    this.pending.shift()?.resolve();
  }
}
