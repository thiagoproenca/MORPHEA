import type { DocumentAssets } from "@morphea/plugin-api";
import type { SessionAssets } from "../session";

/** O hash de uma referência "asset:<hash>", ou `null`. */
export function assetHash(ref: string): string | null {
  const match = /^asset:([0-9a-f]{64})$/.exec(ref);
  return match ? (match[1] as string) : null;
}

/**
 * Anexos para os editores (ADR-040): enviar guarda no Space; mostrar cria um
 * endereço `blob:` uma vez por anexo, liberado ao fechar o Space.
 */
export class AssetUrls implements DocumentAssets {
  private readonly urls = new Map<string, Promise<string>>();

  constructor(
    private readonly store: SessionAssets | undefined,
    /** Como entregar uma cópia ao computador (download na web, Salvar no desktop). */
    private readonly saveFile?: (name: string, data: Uint8Array, mimeType: string) => Promise<boolean>,
  ) {}

  /** Salva uma cópia do anexo com o nome dado. */
  async download(ref: string, name: string): Promise<void> {
    const hash = assetHash(ref);
    const bytes = hash ? await this.store?.read(hash) : null;
    if (!hash || !bytes) throw new Error("Anexo não encontrado na pasta do Space");
    await this.saveFile?.(name, bytes, this.store?.info(hash)?.mime ?? "application/octet-stream");
  }

  get available(): boolean {
    return this.store !== undefined;
  }

  async upload(file: File): Promise<string> {
    if (!this.store) throw new Error("Este Space não aceita anexos");
    const bytes = new Uint8Array(await file.arrayBuffer());
    return this.store.put(bytes, file.name, file.type);
  }

  url(ref: string): Promise<string> {
    const hash = assetHash(ref);
    if (!hash || !this.store) return Promise.resolve(ref);
    let url = this.urls.get(hash);
    if (!url) {
      const store = this.store;
      url = store.read(hash).then((bytes) => {
        if (!bytes) throw new Error("Anexo não encontrado na pasta do Space");
        const type = store.info(hash)?.mime ?? "application/octet-stream";
        return URL.createObjectURL(new Blob([bytes.slice()], { type }));
      });
      // Falhou: tenta de novo da próxima vez.
      url.catch(() => this.urls.delete(hash));
      this.urls.set(hash, url);
    }
    return url;
  }

  /** Nome original do anexo, para baixar e exportar. */
  name(ref: string): string | null {
    const hash = assetHash(ref);
    return hash ? (this.store?.info(hash)?.name ?? null) : null;
  }

  dispose(): void {
    for (const url of this.urls.values()) void url.then(URL.revokeObjectURL, () => undefined);
    this.urls.clear();
  }
}

/**
 * Anexos como os editores recebem (API 0.2.3): passar do limite ou falhar ao
 * gravar avisa a pessoa.
 */
export function documentAssets(
  assets: AssetUrls,
  toast: (message: string, kind: "error") => void,
): DocumentAssets | undefined {
  if (!assets.available) return undefined;
  return {
    upload: (file: File) =>
      assets.upload(file).catch((error: unknown) => {
        toast(error instanceof Error ? error.message : "Não foi possível enviar o arquivo", "error");
        throw error;
      }),
    url: (ref: string) => assets.url(ref),
    download: (ref: string, name: string) =>
      assets.download(ref, name).catch((error: unknown) => {
        toast(error instanceof Error ? error.message : "Não foi possível salvar a cópia", "error");
      }),
  };
}
