import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("atalhos do workbench", () => {
  it("cada atalho pertence a um só comando", () => {
    const source = readFileSync(new URL("../src/workbench/commands.ts", import.meta.url), "utf8");
    const keys = [...source.matchAll(/keybinding: "([^"]+)"/g)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(5);
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
  });
});
