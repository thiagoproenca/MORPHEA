import {
  EventBus,
  SpaceTree,
  TRASH_RETENTION_MS,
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
import { AssetStore, referencesIn, sha256 } from "./assets";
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

/**
 * Diário de recuperação (ADR-025): um armazenamento SÍNCRONO, como o
 * `localStorage` do navegador. Na web, a página pode ser fechada ou
 * recarregada sem esperar uma gravação; antes disso, o app guarda aqui o que
 * ainda não chegou ao disco, e reaplica na próxima abertura.
 */
export interface RecoveryJournal {
  read(key: string): Uint8Array | null;
  /** Lança erro se não couber; quem chama decide o que fazer. */
  write(key: string, data: Uint8Array): void;
  remove(key: string): void;
}

/** Origem das mudanças reaplicadas do diário: sujam o salvamento, para irem ao disco. */
const JOURNAL_ORIGIN = Symbol("morphea.journal");

/** Intervalo mínimo entre duas gravações de `editedAt` do mesmo documento. */
export const EDIT_MARK_INTERVAL = 30_000;

export interface OpenSpaceOptions extends AutoSaveOptions {
  /** Cria o Space se a pasta ainda não tiver `space.yjs`. Padrão: false. */
  create?: boolean;
  /** Diário de recuperação, na web. */
  journal?: RecoveryJournal;
  /** Repassadas ao `SpaceTree` (relógio e IDs, úteis em testes). */
  tree?: Omit<SpaceTreeOptions, "events">;
  /**
   * Ao abrir, apaga de vez o que está na lixeira há mais que isto (ADR-027).
   * Padrão: 30 dias. `null` não apaga nada.
   */
  trashRetentionMs?: number | null;
}

/** Documento aberto. Feche com `release()` quando a aba ou vista fechar. */
export interface StoredDocument {
  /** SHA-256 dos bytes gravados (um arquivo que não existe conta como vazio). */
  readonly hash: string;
  /** Lê os bytes num `Y.Doc` novo, solto do Space. */
  load(): Y.Doc;
}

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
  const bytes = nonEmpty(await store.read(SPACE_FILE));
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
  space.recover(SPACE_FILE, doc);
  const retention = options.trashRetentionMs === undefined ? TRASH_RETENTION_MS : options.trashRetentionMs;
  if (retention !== null) space.tree.purgeExpired(retention);
  // Arquivos de documentos que não existem mais (apagados de vez aqui ou
  // antes desta versão) saem da pasta. Falhar aqui não impede abrir o Space.
  await space.collectGarbage().catch(() => undefined);
  // Anexos que nenhum documento cita há 30 dias (ADR-040). Só ao abrir: no
  // meio do uso, desfazer pode trazer de volta uma imagem apagada.
  await space.collectAssets().catch(() => undefined);
  return space;
}

export class YjsSpace {
  readonly tree: SpaceTree;
  /** Anexos e arquivos do Space (ADR-040). */
  readonly assets: AssetStore;
  private readonly saver: AutoSaver;
  private readonly documents = new Map<NodeId, Promise<OpenDocument>>();
  private readonly journal: RecoveryJournal | null;
  private closed = false;
  private collecting: Promise<string[]> | null = null;
  private collectAgain = false;
  /** Última hora gravada em `editedAt` por documento, e a que espera (ADR-038). */
  private readonly editMarks = new Map<NodeId, { last: number; pending: number; timer: ReturnType<typeof setTimeout> | null }>();
  private readonly clock: () => number;

  /** Use `openSpace`. */
  constructor(
    private readonly store: SpaceStore,
    /** O `Y.Doc` de `space.yjs`. Exposto para a sincronização futura. */
    readonly doc: Y.Doc,
    options: OpenSpaceOptions,
  ) {
    this.saver = new AutoSaver(store, options);
    this.clock = options.tree?.now ?? Date.now;
    this.journal = options.journal ?? null;
    // Gravou no disco: a cópia do diário não é mais necessária.
    this.saver.onSaved = (path) => {
      try {
        this.journal?.remove(this.journalKey(path));
      } catch {
        // Diário indisponível não impede o salvamento.
      }
    };
    this.saver.register(SPACE_FILE, () => Y.encodeStateAsUpdate(doc));
    doc.on("update", (_update: Uint8Array, origin: unknown) => {
      if (origin !== LOAD_ORIGIN) this.saver.markDirty(SPACE_FILE);
    });
    this.tree = new SpaceTree(new YTreeStore(doc), options.tree);
    this.assets = new AssetStore(store, doc, this.clock);
    // Item apagado de vez: o arquivo do conteúdo sai da pasta.
    this.tree.events.on("tree.changed", ({ ids }) => {
      if (this.closed) return;
      if (ids.some((id) => this.tree.resolved().nodes.get(id) === undefined)) {
        void this.collectGarbage().catch(() => undefined);
      }
    });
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
   * O documento como está gravado, sem abri-lo: o hash dos bytes do arquivo e
   * uma função que os lê num `Y.Doc` avulso (que quem chama destrói). Serve ao
   * índice (ADR-044): com o hash igual ao do cache, nem decodifica. `null`
   * quando o arquivo não conta a história toda: o documento está aberto (pode
   * ter edições ainda não gravadas) ou tem cópia no diário de recuperação.
   * Nesses casos, use `openDocument`.
   */
  async peekDocument(id: NodeId): Promise<StoredDocument | null> {
    this.assertOpen();
    const node = this.tree.get(id);
    if (!node || node.kind !== "document") return null;
    const path = documentPath(id);
    if (this.documents.has(id) || this.hasJournal(path)) return null;
    const bytes = nonEmpty(await this.store.read(path));
    // Abriu enquanto lia: o que vale é o aberto.
    if (this.documents.has(id)) return null;
    const data = bytes ?? new Uint8Array();
    return {
      hash: await sha256(data),
      load: () => {
        const doc = new Y.Doc();
        if (bytes) applyFile(doc, bytes, path);
        return doc;
      },
    };
  }

  private hasJournal(path: string): boolean {
    if (!this.journal) return false;
    try {
      const bytes = this.journal.read(this.journalKey(path));
      return bytes !== null && bytes.length > 0;
    } catch {
      return false;
    }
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
      pending = this.loadDocument(path, id);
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
        const exists = this.tree.resolved().nodes.has(id);
        // Apagado de vez enquanto aberto: não grava de novo o que deve sumir.
        if (exists && this.saver.isDirty(path)) await this.saver.flush();
        if (open.refs > 0 || this.documents.get(id) === undefined) return;
        this.documents.delete(id);
        this.saver.unregister(path);
        open.doc.destroy();
        if (!exists) void this.collectGarbage().catch(() => undefined);
      },
    };
  }

  /**
   * Apaga da pasta os arquivos `docs/<id>.yjs` de documentos que não estão
   * mais na árvore (nem na lixeira). Documentos ainda abertos ficam para
   * quando forem liberados. Retorna os caminhos apagados.
   */
  collectGarbage(): Promise<string[]> {
    if (this.collecting) {
      this.collectAgain = true;
      return this.collecting;
    }
    const run = async (): Promise<string[]> => {
      const deleted: string[] = [];
      do {
        this.collectAgain = false;
        const files = await this.store.list(DOCS_DIR);
        for (const path of files) {
          const name = path.slice(DOCS_DIR.length);
          if (!name.endsWith(".yjs") || name.includes("/")) continue;
          const id = name.slice(0, -".yjs".length);
          if (this.closed || this.tree.resolved().nodes.has(id) || this.documents.has(id)) continue;
          await this.store.delete(path);
          try {
            this.journal?.remove(this.journalKey(path));
          } catch {
            // Diário indisponível: a cópia órfã não é reaplicada a nada.
          }
          deleted.push(path);
        }
      } while (this.collectAgain && !this.closed);
      return deleted;
    };
    this.collecting = run().finally(() => {
      this.collecting = null;
    });
    return this.collecting;
  }

  /**
   * Apaga anexos sem uso: procura "asset:<hash>" nos arquivos de todos os
   * documentos que ainda existem (inclusive na lixeira) e no `space.yjs`.
   */
  async collectAssets(graceMs?: number): Promise<string[]> {
    if (this.assets.all().length === 0 && (await this.store.list("assets/")).length === 0) return [];
    const cited = new Set<string>();
    referencesIn(Y.encodeStateAsUpdate(this.doc), cited);
    for (const path of await this.store.list(DOCS_DIR)) {
      const bytes = await this.store.read(path);
      if (bytes) referencesIn(bytes, cited);
    }
    return this.assets.collect(cited, graceMs);
  }

  /** Grava agora tudo o que estiver pendente. */
  flush(): Promise<void> {
    return this.saver.flush();
  }

  /** Grava o que falta e libera todos os documentos. */
  async close(): Promise<void> {
    if (this.closed) return;
    // A última edição de cada documento entra antes de gravar a árvore.
    for (const [id, mark] of this.editMarks) {
      if (mark.timer === null) continue;
      clearTimeout(mark.timer);
      mark.timer = null;
      this.tree.markEdited(id, mark.pending);
    }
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

  /**
   * Guarda no diário, de forma síncrona, tudo o que ainda não chegou ao
   * armazenamento. Para quando a página vai fechar sem esperar a gravação.
   * Devolve false se não houver diário ou se algo não coube nele.
   */
  writeJournal(): boolean {
    const unsaved = this.saver.unsaved();
    if (unsaved.length === 0) return true;
    if (!this.journal) return false;
    let ok = true;
    for (const { path, snapshot } of unsaved) {
      try {
        this.journal.write(this.journalKey(path), snapshot());
      } catch {
        ok = false;
      }
    }
    return ok;
  }

  /** Reaplica o que o diário guardou deste arquivo; vai para o disco no próximo salvamento. */
  recover(path: string, doc: Y.Doc): void {
    if (!this.journal) return;
    let bytes: Uint8Array | null = null;
    try {
      bytes = this.journal.read(this.journalKey(path));
    } catch {
      return;
    }
    if (!bytes || bytes.length === 0) return;
    try {
      // Yjs junta sem duplicar: o que já estava no arquivo não muda.
      Y.applyUpdate(doc, bytes, JOURNAL_ORIGIN);
      this.saver.markDirty(path);
    } catch {
      // Cópia ilegível no diário: descarta, o arquivo do disco continua valendo.
      this.journal.remove(this.journalKey(path));
    }
  }

  private journalKey(path: string): string {
    return `${this.id}/${path}`;
  }

  private async loadDocument(path: string, id: NodeId): Promise<OpenDocument> {
    const doc = new Y.Doc();
    // Arquivo de 0 byte: a página fechou entre criar o arquivo e escrever nele.
    // Nenhum arquivo válido tem 0 byte; vale como documento ainda sem conteúdo.
    const bytes = nonEmpty(await this.store.read(path));
    if (bytes) applyFile(doc, bytes, path);
    this.saver.register(path, () => Y.encodeStateAsUpdate(doc));
    doc.on("update", (_update: Uint8Array, origin: unknown) => {
      if (origin === LOAD_ORIGIN) return;
      this.saver.markDirty(path);
      this.noteEdit(id);
    });
    this.recover(path, doc);
    return { doc, refs: 0 };
  }

  /**
   * O conteúdo de um documento mudou: guarda a hora em `editedAt`, no máximo
   * uma vez a cada `EDIT_MARK_INTERVAL`, para não gravar a árvore a cada tecla.
   * A última edição de uma rajada entra quando o intervalo termina.
   */
  private noteEdit(id: NodeId): void {
    if (this.closed) return;
    const now = this.clock();
    let mark = this.editMarks.get(id);
    if (!mark) this.editMarks.set(id, (mark = { last: -Infinity, pending: now, timer: null }));
    mark.pending = now;
    if (now - mark.last >= EDIT_MARK_INTERVAL) {
      mark.last = now;
      this.tree.markEdited(id, now);
      return;
    }
    if (mark.timer !== null) return;
    const current = mark;
    current.timer = setTimeout(() => {
      current.timer = null;
      if (this.closed) return;
      current.last = current.pending;
      this.tree.markEdited(id, current.pending);
    }, EDIT_MARK_INTERVAL - (now - mark.last));
  }

  private meta(): Y.Map<unknown> {
    return this.doc.getMap(META_KEY);
  }

  private assertOpen(): void {
    if (this.closed) throw new SpaceError("closed", "O Space já foi fechado");
  }
}

function nonEmpty(bytes: Uint8Array | null): Uint8Array | null {
  return bytes && bytes.length > 0 ? bytes : null;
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
