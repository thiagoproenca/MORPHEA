/// <reference types="node" />
// Só este teste lê arquivos; o shell em si não enxerga os tipos do Node.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { icons } from "lucide-react";
import { describe, expect, it } from "vitest";
import { TYPE_ICONS } from "../src/metadata/Metadata";

/** Arquivos de código do app que passam ícones por nome ("file-text"). */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name: string) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" || name === "dist" ? [] : sources(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const ROOT = join(import.meta.dirname, "../../..");
const DIRS = ["packages/shell/src", "packages/app/src", "plugins"].map((d) => join(ROOT, d));

describe("ícones por nome", () => {
  it("todo nome usado existe no Lucide (senão aparece um arquivo genérico)", () => {
    const names = new Set<string>();
    for (const file of DIRS.flatMap(sources)) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/\bicon: "([a-z0-9-]+)"|<Icon name="([a-z0-9-]+)"/g)) names.add((m[1] ?? m[2]) as string);
    }
    for (const name of Object.values(TYPE_ICONS)) names.add(name);
    expect(names.size).toBeGreaterThan(10);
    const pascal = (n: string) => n.replace(/(^|-)([a-z0-9])/g, (_m, _d, c: string) => c.toUpperCase());
    const missing = [...names].filter((n) => !(pascal(n) in icons));
    expect(missing).toEqual([]);
  });
});

describe("ícone escolhido para um item (ADR-038)", () => {
  it("todo ícone Lucide do seletor é gravável e desenhável pelo nome", async () => {
    const { parseIcon } = await import("@morphea/core");
    const { LUCIDE_NAMES } = await import("../src/header/IconPicker");
    expect(LUCIDE_NAMES.length).toBeGreaterThan(1000);
    const pascal = (n: string) => n.replace(/(^|-)([a-z0-9])/g, (_m, _d, c: string) => c.toUpperCase());
    for (const name of LUCIDE_NAMES) {
      expect(parseIcon(`lucide:${name}`), name).not.toBeNull();
      expect(icons[pascal(name) as keyof typeof icons], name).toBeDefined();
    }
  });

  it("emoji com vários pontos de código vale; texto qualquer não", async () => {
    const { parseIcon } = await import("@morphea/core");
    expect(parseIcon("emoji:👩🏽‍💻")).toEqual({ kind: "emoji", value: "👩🏽‍💻" });
    expect(parseIcon("emoji:")).toBeNull();
    expect(parseIcon("emoji:a b")).toBeNull();
    expect(parseIcon("lucide:BookOpen")).toBeNull();
    expect(parseIcon("imagem:x.png")).toBeNull();
  });
});
