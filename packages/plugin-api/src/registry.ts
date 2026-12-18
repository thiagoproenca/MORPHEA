import { EventBus, type Unsubscribe } from "@morphea/core";

export class RegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RegistryError";
  }
}

interface RegistryEvents<T> extends Record<string, unknown> {
  changed: { added: T[]; removed: T[] };
}

/**
 * Registro genérico de contribuições (comandos, vistas, tipos de documento).
 * O shell descobre tudo por aqui, nunca por import direto (ADR-002).
 */
export class Registry<T extends { readonly id: string }> {
  readonly events = new EventBus<RegistryEvents<T>>();
  private readonly items = new Map<string, T>();

  constructor(private readonly kind: string) {}

  register(item: T): Unsubscribe {
    if (this.items.has(item.id)) throw new RegistryError(`${this.kind} já registrado: ${item.id}`);
    this.items.set(item.id, item);
    this.events.emit("changed", { added: [item], removed: [] });
    return () => {
      if (this.items.get(item.id) !== item) return;
      this.items.delete(item.id);
      this.events.emit("changed", { added: [], removed: [item] });
    };
  }

  get(id: string): T | undefined {
    return this.items.get(id);
  }

  has(id: string): boolean {
    return this.items.has(id);
  }

  /** Em ordem de id, para listas estáveis na interface. */
  all(): T[] {
    return [...this.items.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
}
