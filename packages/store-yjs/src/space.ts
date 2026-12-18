import {
  EventBus,
  SpaceTree,
  ulid,
  type NodeId,
  type SaveEvents,
  type SaveState,
  type SpaceStore,
  type SpaceTreeOptions,
  type Unsubscribe,
} from "@morphea/core";
import * as Y from "yjs";
import { AutoSaver, type AutoSaveOptions } from "./autosave";
import { YTreeStore } from "./tree-store";

/** Versão do formato da pasta do Space. Sobe quando o formato mudar de forma incompatível. */
export const FORMAT_VERSION = 1;
export const SPACE_FILE = "space.yjs";
export const DOCS_DIR = "docs/";
const META_KEY = "meta";
const DOC_ID = /^[0-9A-Za-z_-]{1,64}$/;

/** Caminho do conteúdo de um documento: `docs/<id>.yjs`. */
export function documentPath(id: NodeId): string {
  if (!DOC_ID.test(id)) throw new SpaceError("invalid-document", `ID de documento inválido: ${id}`);
  return `${DOCS_DIR}${id}.yjs`;
}

export type SpaceErrorCode =
  | "not-found"
  | "corrupt"
  | "unsupported-format"
  | "invalid-document"
  | "closed";

export class SpaceError extends Error {
  constructor(
    readonly code: SpaceErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "SpaceError";
  }
}

/** Origem das mudanças aplicadas ao ler um arquivo; não sujam o salvamento. */
const LOAD_ORIGIN = Symbol("morphea.load");

export interface OpenSpaceOptions extends AutoSaveOptions {
  /** Cria o Space se a pasta ainda não tiver `space.yjs`. Padrão: false. */
  create?: boolean;
  /** Repassadas ao `SpaceTree` (relógio e IDs, úteis em testes). */
  tree?: Omit<SpaceTreeOptions, "events">;
}

/** Documento aberto. Feche com `release()` quando a aba ou vista fechar. */
export interface DocumentHandle {
  readonly id: NodeId;
  readonly doc: Y.Doc;
  /** Grava o que faltar e libera o documento quando ninguém mais o usa. */
  release(): Promise<void>;
}

interface OpenDocument {
  doc: Y.Doc;
  refs: number;
}

/**
 * Abre a pasta de um Space: lê `space.yjs`, monta a árvore e passa a salvar
 * sozinho. Documentos são carregados sob demanda com `openDocument`.
 *
 * Se `space.yjs` existir mas não puder ser lido, a abertura falha e nada é
 * gravado: um Space corrompido nunca é sobrescrito por um vazio.
 */
export async function openSpace(store: SpaceStore, options: OpenSpaceOptions = {}): Promise<YjsSpace> {
  const doc = new Y.Doc();
  const bytes = await store.read(SPACE_FILE);
  if (bytes) {
    applyFile(doc, bytes, SPACE_FILE);
    checkMeta(doc);
  } else if (!options.create) {
    throw new SpaceError("not-found", "Esta pasta não é um Space (falta space.yjs)");
  }
  const space = new YjsSpace(store, doc, options);
  if (!bytes) {
    space.initialize(options.tree?.newId ?? ulid);
    await space.flush();
  }
  return space;
}

export class YjsSpace {
  readonly tree: SpaceTree;
  private readonly saver: AutoSaver;
  private readonly documents = new Map<NodeId, Promise<OpenDocument>>();
  private closed = false;

  /** Use `openSpace`. */
  constructor(
    private readonly store: SpaceStore,
    /** O `Y.Doc` de `space.yjs`. Exposto para a sincronização futura. */
    readonly doc: Y.Doc,
    options: OpenSpaceOptions,
  ) {
    this.saver = new AutoSaver(store, options);
    this.saver.register(SPACE_FILE, () => Y.encodeStateAsUpdate(doc));
    doc.on("update", (_update: Uint8Array, origin: unknown) => {
      if (origin !== LOAD_ORIGIN) this.saver.markDirty(SPACE_FILE);
    });
    this.tree = new SpaceTree(new YTreeStore(doc), options.tree);
  }

  /** ID estável do Space, guardado em `space.yjs` (endereço morphea://<spaceId>/<docId>). */
  get id(): string {
    return this.meta().get("spaceId") as string;
  }

  /** Nome do Space, ou `null` para usar o nome da pasta. */
  get name(): string | null {
    const name = this.meta().get("name");
    return typeof name === "string" && name.trim() !== "" ? name : null;
  }

  /** Cor de destaque do Space (#rrggbb), ou `null`. */
  get color(): string | null {
    const color = this.meta().get("color");
    return typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color) ? color : null;
  }

  /** Define nome e cor do Space. `null` remove. */
  setIdentity(identity: { name?: string | null; color?: string | null }): void {
    if (identity.color && !/^#[0-9a-fA-F]{6}$/.test(identity.color)) {
      throw new SpaceError("invalid-document", `Cor inválida: ${identity.color}`);
    }
    this.doc.transact(() => {
      const meta = this.meta();
      for (const key of ["name", "color"] as const) {
        const value = identity[key];
        if (value === undefined) continue;
        if (value === null || value.trim() === "") meta.delete(key);
        else meta.set(key, key === "name" ? value.trim().slice(0, 120) : value);
      }
    });
  }

  get saveState(): SaveState {
    return this.saver.state;
  }

  get saveError(): unknown {
    return this.saver.error;
  }

  onSaveState(listener: (payload: SaveEvents["save.state"]) => void): Unsubscribe {
    return this.saver.events.on("save.state", listener);
  }

  /**
   * Abre o conteúdo de um documento da árvore. Duas aberturas do mesmo
   * documento recebem o mesmo `Y.Doc`. Documento sem arquivo ainda começa vazio.
   */
  async openDocument(id: NodeId): Promise<DocumentHandle> {
    this.assertOpen();
    const node = this.tree.get(id);
    if (!node || node.kind !== "document") {
      throw new SpaceError("invalid-document", `Não é um documento deste Space: ${id}`);
    }
    const path = documentPath(id);
    let pending = this.documents.get(id);
    if (!pending) {
      pending = this.loadDocument(path);
      this.documents.set(id, pending);
      pending.catch(() => this.documents.delete(id));
    }
    const open = await pending;
    open.refs++;
    let released = false;
    return {
      id,
      doc: open.doc,
      release: async () => {
        if (released) return;
        released = true;
        open.refs--;
        if (open.refs > 0) return;
        if (this.saver.isDirty(path)) await this.saver.flush();
        if (open.refs > 0 || this.documents.get(id) === undefined) return;
        this.documents.delete(id);
        this.saver.unregister(path);
        open.doc.destroy();
      },
    };
  }

  /** Grava agora tudo o que estiver pendente. */
  flush(): Promise<void> {
    return this.saver.flush();
  }

  /** Grava o que falta e libera todos os documentos. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    try {
      await this.saver.close();
    } finally {
      for (const pending of this.documents.values()) {
        void pending.then((open) => open.doc.destroy(), () => undefined);
      }
      this.documents.clear();
      this.doc.destroy();
    }
  }

  /** Grava a identidade de um Space novo. Usado só por `openSpace`. */
  initialize(newId: () => string): void {
    this.doc.transact(() => {
      const meta = this.meta();
      meta.set("formatVersion", FORMAT_VERSION);
      meta.set("spaceId", newId());
    });
  }

  private async loadDocument(path: string): Promise<OpenDocument> {
    const doc = new Y.Doc();
    const bytes = await this.store.read(path);
    if (bytes) applyFile(doc, bytes, path);
    this.saver.register(path, () => Y.encodeStateAsUpdate(doc));
    doc.on("update", (_update: Uint8Array, origin: unknown) => {
      if (origin !== LOAD_ORIGIN) this.saver.markDirty(path);
    });
    return { doc, refs: 0 };
  }

  private meta(): Y.Map<unknown> {
    return this.doc.getMap(META_KEY);
  }

  private assertOpen(): void {
    if (this.closed) throw new SpaceError("closed", "O Space já foi fechado");
  }
}

function applyFile(doc: Y.Doc, bytes: Uint8Array, path: string): void {
  try {
    Y.applyUpdate(doc, bytes, LOAD_ORIGIN);
  } catch (cause) {
    throw new SpaceError("corrupt", `Não foi possível ler ${path}`, { cause });
  }
  // Bytes truncados podem ser aceitos em silêncio, com partes à espera de
  // dependências que nunca chegam. Abrir assim e salvar depois apagaria dados.
  if (doc.store.pendingStructs !== null || doc.store.pendingDs !== null) {
    throw new SpaceError("corrupt", `${path} está incompleto`);
  }
}

function checkMeta(doc: Y.Doc): void {
  const meta = doc.getMap(META_KEY);
  const version = meta.get("formatVersion");
  const spaceId = meta.get("spaceId");
  if (typeof version !== "number" || typeof spaceId !== "string") {
    throw new SpaceError("corrupt", `${SPACE_FILE} não tem a identificação do Space`);
  }
  if (version > FORMAT_VERSION) {
    throw new SpaceError(
      "unsupported-format",
      `Este Space foi salvo por uma versão mais nova do MORPHÈA (formato ${version})`,
    );
  }
}
