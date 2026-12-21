import { describe, expect, it } from "vitest";
import { parseWebUrl, webEmbed } from "../src/providers";

const embed = (raw: string) => webEmbed(parseWebUrl(raw) as URL);

describe("embeds externos (ADR-042)", () => {
  it("aceita só https (http vira https); recusa javascript:, data: e lixo", () => {
    expect(parseWebUrl("youtube.com/watch?v=abc")?.href).toBe("https://youtube.com/watch?v=abc");
    expect(parseWebUrl("http://example.org")?.protocol).toBe("https:");
    expect(parseWebUrl("javascript:alert(1)")).toBeNull();
    expect(parseWebUrl("data:text/html,x")).toBeNull();
    expect(parseWebUrl("não é link")).toBeNull();
  });

  it("YouTube em todos os formatos vira o endereço sem cookies, com o início", () => {
    for (const link of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s", "https://youtu.be/dQw4w9WgXcQ?t=90", "https://youtube.com/shorts/dQw4w9WgXcQ?start=90"]) {
      expect(embed(link)).toMatchObject({ src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=90", provider: "YouTube" });
    }
  });

  it("Google Maps: lugar, coordenadas e o endereço de incorporar", () => {
    expect(embed("https://www.google.com/maps/place/Pra%C3%A7a+da+S%C3%A9/@-23.55,-46.63,17z/data=abc").src).toBe(
      "https://maps.google.com/maps?q=Pra%C3%A7a%20da%20S%C3%A9&z=17&output=embed",
    );
    expect(embed("https://www.google.com/maps/@-23.55,-46.63,15z").src).toBe("https://maps.google.com/maps?q=-23.55%2C-46.63&z=15&output=embed");
    expect(embed("https://www.google.com/maps/embed?pb=!1m18").src).toBe("https://www.google.com/maps/embed?pb=!1m18");
  });

  it("OpenStreetMap, Vimeo, Spotify, Figma, CodePen e Loom", () => {
    expect(embed("https://www.openstreetmap.org/#map=15/-23.5500/-46.6300").src).toMatch(
      /^https:\/\/www\.openstreetmap\.org\/export\/embed\.html\?bbox=.*&marker=-23\.55,-46\.63$/,
    );
    expect(embed("https://vimeo.com/76979871").src).toBe("https://player.vimeo.com/video/76979871");
    expect(embed("https://open.spotify.com/intl-pt/track/4uLU6hMCjMI75M1A2tKUQC")).toMatchObject({
      src: "https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC",
      height: 152,
    });
    expect(embed("https://www.figma.com/design/abc/Tela").src).toContain("figma.com/embed?embed_host=morphea&url=");
    expect(embed("https://codepen.io/ana/pen/xyz").src).toBe("https://codepen.io/ana/embed/xyz?default-tab=result");
    expect(embed("https://www.loom.com/share/123abc").src).toBe("https://www.loom.com/embed/123abc");
  });

  it("site qualquer vai como está", () => {
    expect(embed("https://pt.wikipedia.org/wiki/SQL")).toEqual({ src: "https://pt.wikipedia.org/wiki/SQL", provider: "", height: 480 });
  });
});
