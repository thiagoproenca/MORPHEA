import { Settings } from "@morphea/core";
import { PluginHost, type DocumentTypeDefinition, type Workspace } from "@morphea/plugin-api";
import { describe, expect, it } from "vitest";
import { creatableTypes, importerFor } from "../src/assets/import";

const type = (id: string, accepts?: string[]): DocumentTypeDefinition => ({
  id,
  title: id,
  icon: "file",
  mount: () => ({ dispose() {} }),
  ...(accepts ? { importFile: { accepts, write: () => undefined } } : {}),
});

describe("importar arquivos (ADR-040)", () => {
  it("o tipo mais específico ganha; quem só cria do zero fica fora da importação", () => {
    const host = new PluginHost({ settings: new Settings(), workspace: {} as Workspace });
    host.documentTypes.register(type("page"));
    host.documentTypes.register(type("file", ["*/*"]));
    host.documentTypes.register(type("images", ["image/*"]));
    host.documentTypes.register(type("csv", ["text/csv"]));
    expect(importerFor(host, "application/pdf")?.id).toBe("file");
    expect(importerFor(host, "image/png")?.id).toBe("images");
    expect(importerFor(host, "text/csv")?.id).toBe("csv");
    expect(creatableTypes(host).map((t) => t.id)).toEqual(["page"]);
  });
});
