import { MemorySpaceStore } from "@morphea/core";
import { describe, expect, it } from "vitest";
import { readWorkspaceFile, WORKSPACE_PATH, writeWorkspaceFile } from "../src/workbench/workspace-file";

describe("Layout salvo por Space", () => {
  it("grava e lê de volta", async () => {
    const files = new MemorySpaceStore();
    const data = { version: 1 as const, layout: { grid: {} }, sidebar: { visible: false, width: 300 }, rightVisible: true, expanded: ["p1"] };
    await writeWorkspaceFile(files, data);
    expect(await readWorkspaceFile(files)).toEqual(data);
  });

  it("arquivo ausente, ilegível ou de outra versão não impede abrir o Space", async () => {
    const files = new MemorySpaceStore();
    expect(await readWorkspaceFile(files)).toBeNull();
    await files.write(WORKSPACE_PATH, new TextEncoder().encode("{ quebrado"));
    expect(await readWorkspaceFile(files)).toBeNull();
    await files.write(WORKSPACE_PATH, new TextEncoder().encode('{"version": 9, "sidebar": {}}'));
    expect(await readWorkspaceFile(files)).toBeNull();
  });

  it("completa campos faltando com padrões", async () => {
    const files = new MemorySpaceStore();
    await files.write(WORKSPACE_PATH, new TextEncoder().encode('{"version": 1, "sidebar": {"width": "x"}, "expanded": ["a", 3]}'));
    expect(await readWorkspaceFile(files)).toEqual({
      version: 1,
      layout: null,
      sidebar: { visible: true, width: 260 },
      rightVisible: false,
      expanded: ["a"],
    });
  });
});
