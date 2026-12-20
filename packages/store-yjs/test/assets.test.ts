import { MemorySpaceStore } from "@morphea/core";
import { describe, expect, it } from "vitest";
import { ASSET_GRACE_MS, AssetError, MAX_ASSET_BYTES, parseAssetRef } from "../src/assets";
import { openSpace } from "../src/space";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("anexos do Space (ADR-040)", () => {
  it("guarda por hash: o mesmo conteúdo uma vez só, com o nome de quando chegou", async () => {
    const store = new MemorySpaceStore();
    const space = await openSpace(store, { create: true });
    const a = await space.assets.put(bytes("png falso"), "foto.png", "image/png");
    const b = await space.assets.put(bytes("png falso"), "outra.png", "image/png");
    expect(a).toBe(b);
    const hash = parseAssetRef(a) as string;
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await store.list("assets/")).toEqual([`assets/${hash}`]);
    expect(space.assets.info(hash)).toMatchObject({ name: "foto.png", mime: "image/png", size: 9 });
    expect(new TextDecoder().decode((await space.assets.read(hash)) ?? new Uint8Array())).toBe("png falso");
    await space.close();
    const reopened = await openSpace(store);
    expect(reopened.assets.info(hash)?.name).toBe("foto.png");
    await reopened.close();
  });

  it("recusa arquivo acima do limite", async () => {
    const space = await openSpace(new MemorySpaceStore(), { create: true });
    await expect(space.assets.put(new Uint8Array(MAX_ASSET_BYTES + 1), "grande.mp4", "video/mp4")).rejects.toThrow(AssetError);
    await space.close();
  });

  it("apaga o que ninguém cita depois do prazo; o que um documento cita (mesmo na lixeira) fica", async () => {
    let time = 1_000_000;
    const store = new MemorySpaceStore();
    const space = await openSpace(store, { create: true, tree: { now: () => time } });
    const used = await space.assets.put(bytes("usado"), "a.png", "image/png");
    const loose = await space.assets.put(bytes("solto"), "b.png", "image/png");
    const doc = space.tree.createDocument({ name: "Aula", docType: "page" });
    const handle = await space.openDocument(doc.id);
    handle.doc.getXmlFragment("page").insert(0, [new (await import("yjs")).XmlText(`imagem ${used}`)]);
    await handle.release();
    space.tree.moveToTrash(doc.id);
    await space.flush();

    expect(await space.collectAssets()).toEqual([]); // dentro do prazo
    time += ASSET_GRACE_MS + 1;
    expect(await space.collectAssets()).toEqual([parseAssetRef(loose)]);
    expect(space.assets.info(parseAssetRef(used) as string)).not.toBeNull();
    expect(await store.list("assets/")).toEqual([`assets/${parseAssetRef(used)}`]);
    await space.close();
  });
});
