import type { SpaceStore } from "@morphea/core";
import * as Y from "yjs";

/**
 * Anexos e arquivos do Space (ADR-040). O conteúdo fica em `assets/<hash>`,
 * com o hash SHA-256 dos bytes: o mesmo arquivo ocupa espaço uma vez e
 * renomear não quebra nada. Nome original, tipo e tamanho ficam no
 * `space.yjs`. Documentos guardam a referência "asset:<hash>".
 */
export const ASSETS_DIR = "assets/";
export const ASSETS_KEY = "assets";
/** Limite por arquivo: na web o navegador limita o espaço total. */
export const MAX_ASSET_BYTES = 100 * 1024 * 1024;
/** Sem uso há tanto tempo, o anexo sai da pasta (o mesmo prazo da lixeira). */
export const ASSET_GRACE_MS = 30 * 24 * 60 * 60 * 1000;

const HASH = /^[0-9a-f]{64}$/;
const REFERENCE = /asset:([0-9a-f]{64})/g;

export interface AssetInfo {
  readonly hash: string;
  /** Nome do arquivo quando chegou, usado na exportação e no download. */
  readonly name: string;
  readonly mime: string;
  readonly size: number;
  readonly addedAt: number;
}

export class AssetError extends Error {
  constructor(
    readonly code: "too-large" | "not-found",
    message: string,
  ) {
    super(message);
    this.name = "AssetError";
  }
}

export function assetPath(hash: string): string {
  if (!HASH.test(hash)) throw new AssetError("not-found", "Anexo inválido");
  return `${ASSETS_DIR}${hash}`;
}

/** O hash de uma referência "asset:<hash>", ou `null`. */
export function parseAssetRef(ref: string): string | null {
  const match = /^asset:([0-9a-f]{64})$/.exec(ref);
  return match ? (match[1] as string) : null;
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes.slice().buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Referências "asset:<hash>" em bytes de um arquivo do Space (Yjs grava texto em UTF-8). */
export function referencesIn(bytes: Uint8Array, into: Set<string>): void {
  const text = new TextDecoder("latin1").decode(bytes);
  for (const match of text.matchAll(REFERENCE)) into.add(match[1] as string);
}

export class AssetStore {
  private readonly meta: Y.Map<unknown>;

  constructor(
    private readonly store: SpaceStore,
    doc: Y.Doc,
    private readonly now: () => number,
  ) {
    this.meta = doc.getMap<unknown>(ASSETS_KEY);
  }

  /** Guarda o arquivo (se ainda não existir) e devolve a referência "asset:<hash>". */
  async put(bytes: Uint8Array, name: string, mime: string): Promise<string> {
    if (bytes.byteLength > MAX_ASSET_BYTES) {
      throw new AssetError("too-large", `“${name}” tem mais de ${MAX_ASSET_BYTES / 1024 / 1024} MB, o limite por arquivo`);
    }
    const hash = await sha256(bytes);
    const path = assetPath(hash);
    if (!this.meta.has(hash) || (await this.store.read(path)) === null) await this.store.write(path, bytes);
    if (!this.meta.has(hash)) {
      const info: AssetInfo = {
        hash,
        name: name.trim() || "arquivo",
        mime: mime || "application/octet-stream",
        size: bytes.byteLength,
        addedAt: this.now(),
      };
      this.meta.set(hash, info);
    }
    return `asset:${hash}`;
  }

  info(hash: string): AssetInfo | null {
    const value = this.meta.get(hash);
    return isInfo(value) ? value : null;
  }

  all(): AssetInfo[] {
    return [...this.meta.values()].filter(isInfo);
  }

  async read(hash: string): Promise<Uint8Array | null> {
    if (!HASH.test(hash)) return null;
    return this.store.read(assetPath(hash));
  }

  /**
   * Apaga os anexos que nenhum arquivo do Space cita há mais de `graceMs`.
   * `cited` são os hashes achados nos documentos e no `space.yjs`.
   */
  async collect(cited: ReadonlySet<string>, graceMs = ASSET_GRACE_MS): Promise<string[]> {
    const removed: string[] = [];
    const now = this.now();
    for (const info of this.all()) {
      if (cited.has(info.hash) || now - info.addedAt < graceMs) continue;
      await this.store.delete(assetPath(info.hash));
      this.meta.delete(info.hash);
      removed.push(info.hash);
    }
    // Arquivo em assets/ sem registro (gravação interrompida): fora, se ninguém cita.
    for (const path of await this.store.list(ASSETS_DIR)) {
      const hash = path.slice(ASSETS_DIR.length);
      if (!HASH.test(hash) || this.meta.has(hash) || cited.has(hash)) continue;
      await this.store.delete(path);
      removed.push(hash);
    }
    return removed;
  }
}

function isInfo(value: unknown): value is AssetInfo {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.hash === "string" &&
    HASH.test(v.hash) &&
    typeof v.name === "string" &&
    typeof v.mime === "string" &&
    typeof v.size === "number" &&
    typeof v.addedAt === "number"
  );
}
