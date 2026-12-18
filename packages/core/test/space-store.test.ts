import { describe, expect, it } from "vitest";
import { describeSpaceStore } from "../testing/space-store-contract";
import { MemorySpaceStore } from "../src/storage/memory-space-store";
import { assertSpacePath, SpacePathError } from "../src/storage/space-store";

describe("assertSpacePath", () => {
  it("aceita caminhos relativos comuns", () => {
    for (const path of ["space.yjs", "docs/01J9Z3K8Q4W5E6R7T8Y9U0I1O2.yjs", "assets/ab-cd_1.png", "espelho/Faculdade/Prova 1.md"]) {
      expect(assertSpacePath(path)).toBe(path);
    }
  });

  it("recusa caminhos que saem da pasta do Space", () => {
    for (const path of ["", "/etc/passwd", "../fora", "docs/../../fora", "docs//x", "./space.yjs", "docs\\x", "docs/"]) {
      expect(() => assertSpacePath(path), path).toThrow(SpacePathError);
    }
  });
});

describeSpaceStore("MemorySpaceStore", async () => new MemorySpaceStore());
