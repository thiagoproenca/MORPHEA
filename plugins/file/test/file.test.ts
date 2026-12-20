import { Y } from "@morphea/plugin-api";
import { describe, expect, it } from "vitest";
import { formatSize, readFile, viewerFor, writeFile } from "../src/file";

describe("arquivo do Space (ADR-040)", () => {
  it("guarda e lê a referência, o tipo, o tamanho e o nome", () => {
    const doc = new Y.Doc();
    expect(readFile(doc)).toBeNull();
    const ref = `asset:${"d".repeat(64)}`;
    writeFile(doc, { ref, name: "relatorio.pdf", mime: "application/pdf", size: 2048 });
    expect(readFile(doc)).toEqual({ ref, name: "relatorio.pdf", mime: "application/pdf", size: 2048 });
  });

  it("escolhe o visualizador pelo tipo, ou pela extensão quando o tipo não diz", () => {
    expect(viewerFor("application/pdf", "a")).toBe("pdf");
    expect(viewerFor("application/octet-stream", "prova.PDF")).toBe("pdf");
    expect(viewerFor("image/svg+xml", "logo.svg")).toBe("image");
    expect(viewerFor("video/mp4", "aula.mp4")).toBe("video");
    expect(viewerFor("audio/mpeg", "aula.mp3")).toBe("audio");
    expect(viewerFor("text/csv", "notas.csv")).toBe("text");
    expect(viewerFor("", "config.yaml")).toBe("text");
    expect(viewerFor("application/zip", "fotos.zip")).toBe("none");
  });

  it("tamanho legível", () => {
    expect(formatSize(900)).toBe("900 bytes");
    expect(formatSize(2048)).toBe("2 KB");
    expect(formatSize(5.5 * 1024 * 1024)).toBe("5,5 MB");
  });
});
