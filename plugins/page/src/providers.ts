/**
 * Embeds externos (ADR-042): links comuns de serviços conhecidos viram o
 * endereço que o serviço oferece para ser mostrado dentro de outro app.
 * Qualquer outro site é tentado como está.
 */
export interface WebEmbed {
  /** Endereço para o quadro. */
  readonly src: string;
  /** Nome do serviço, para o rodapé; vazio num site qualquer. */
  readonly provider: string;
  /** Altura em px, ou a proporção largura/altura (16:9 = 16/9) para vídeos. */
  readonly height?: number;
  readonly aspect?: number;
  /** Serviço que o Obsidian mostra com `![](link)` na exportação. */
  readonly obsidian?: boolean;
}

/** Só https: (e http: transformado): nada de javascript:, data: ou arquivos. */
export function parseWebUrl(raw: string): URL | null {
  const text = raw.trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
    if (url.protocol === "http:") url.protocol = "https:";
    if (url.protocol !== "https:" || !url.hostname.includes(".")) return null;
    return url;
  } catch {
    return null;
  }
}

function host(url: URL): string {
  return url.hostname.replace(/^(www|m)\./, "");
}

/** Segundos de "t=1m30s", "t=90" ou "start=90". */
function seconds(value: string | null): number {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0;
}

export function webEmbed(url: URL): WebEmbed {
  const h = host(url);
  const path = url.pathname;

  // YouTube, no domínio sem cookies de rastreio.
  let video: string | undefined;
  if (h === "youtu.be") video = path.slice(1).split("/")[0];
  else if (h === "youtube.com" || h === "youtube-nocookie.com" || h === "music.youtube.com") {
    video = url.searchParams.get("v") ?? /^\/(?:embed|shorts|live)\/([^/?#]+)/.exec(path)?.[1];
  }
  if (video && /^[\w-]{6,20}$/.test(video)) {
    const start = seconds(url.searchParams.get("t") ?? url.searchParams.get("start"));
    return {
      src: `https://www.youtube-nocookie.com/embed/${video}${start ? `?start=${start}` : ""}`,
      provider: "YouTube",
      aspect: 16 / 9,
      obsidian: true,
    };
  }

  if (h === "vimeo.com" && /^\/\d+/.test(path)) {
    return { src: `https://player.vimeo.com/video/${path.slice(1).split("/")[0]}`, provider: "Vimeo", aspect: 16 / 9 };
  }
  if (h === "player.vimeo.com") return { src: url.href, provider: "Vimeo", aspect: 16 / 9 };

  if (h === "loom.com" && /^\/(share|embed)\//.test(path)) {
    return { src: `https://www.loom.com/embed/${path.split("/")[2]}`, provider: "Loom", aspect: 16 / 9 };
  }

  // Google Maps: o endereço de "Incorporar um mapa" vai direto; lugares,
  // buscas e coordenadas viram a busca do mapa em modo embutido.
  if ((h === "google.com" || /^google\.[a-z.]+$/.test(h) || h === "maps.google.com") && (path.startsWith("/maps") || h === "maps.google.com")) {
    if (path.startsWith("/maps/embed")) return { src: url.href, provider: "Google Maps", height: 420 };
    const place = /\/maps\/(?:place|search)\/([^/@]+)/.exec(path)?.[1];
    const at = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?)z)?/.exec(path);
    const query = place ? decodeURIComponent(place.replace(/\+/g, " ")) : (url.searchParams.get("q") ?? (at ? `${at[1]},${at[2]}` : ""));
    if (query) {
      const zoom = at?.[3] ? `&z=${Math.round(Number(at[3]))}` : "";
      return {
        src: `https://maps.google.com/maps?q=${encodeURIComponent(query)}${zoom}&output=embed`,
        provider: "Google Maps",
        height: 420,
      };
    }
  }

  // OpenStreetMap: "#map=zoom/lat/lon" vira o mapa embutido com marcador.
  if (h === "openstreetmap.org") {
    const m = /map=(\d+)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/.exec(url.hash);
    if (m) {
      const [zoom, lat, lon] = [Number(m[1]), Number(m[2]), Number(m[3])];
      const span = 360 / 2 ** zoom;
      const bbox = [lon - span, lat - span / 2, lon + span, lat + span / 2].map((n) => n.toFixed(5)).join(",");
      return {
        src: `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lon}`,
        provider: "OpenStreetMap",
        height: 420,
      };
    }
  }

  if (h === "open.spotify.com") {
    const m = /^\/(?:intl-[a-z-]+\/)?(?:embed\/)?(track|album|playlist|episode|show|artist)\/([A-Za-z0-9]+)/.exec(path);
    if (m) {
      return { src: `https://open.spotify.com/embed/${m[1]}/${m[2]}`, provider: "Spotify", height: m[1] === "track" || m[1] === "episode" ? 152 : 352 };
    }
  }

  if (h === "figma.com" && /^\/(file|design|proto|board)\//.test(path)) {
    return { src: `https://www.figma.com/embed?embed_host=morphea&url=${encodeURIComponent(url.href)}`, provider: "Figma", height: 450 };
  }

  if (h === "codepen.io") {
    const m = /^\/([^/]+)\/(?:pen|embed)\/([^/?#]+)/.exec(path);
    if (m) return { src: `https://codepen.io/${m[1]}/embed/${m[2]}?default-tab=result`, provider: "CodePen", height: 400 };
  }

  return { src: url.href, provider: "", height: 480 };
}

/** O site, como aparece no cartão: "pt.wikipedia.org". */
export function siteOf(url: URL): string {
  return url.hostname.replace(/^www\./, "");
}
