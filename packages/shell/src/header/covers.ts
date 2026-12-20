/**
 * Galeria de capas sem imagem (ADR-040), como a do Notion: cores lisas e
 * gradientes. O documento guarda "color:<id>"; um id que deixou de existir
 * mostra a primeira cor.
 */
export const COVER_GALLERY: readonly { id: string; label: string; css: string }[] = [
  { id: "red", label: "Vermelho", css: "#e5534b" },
  { id: "orange", label: "Laranja", css: "#e8883a" },
  { id: "yellow", label: "Amarelo", css: "#e3b341" },
  { id: "green", label: "Verde", css: "#46a758" },
  { id: "teal", label: "Verde-azulado", css: "#12a594" },
  { id: "blue", label: "Azul", css: "#3e7bd6" },
  { id: "purple", label: "Violeta", css: "#7c5cff" },
  { id: "pink", label: "Rosa", css: "#d6409f" },
  { id: "gray", label: "Cinza", css: "#6b7280" },
  { id: "sunset", label: "Pôr do sol", css: "linear-gradient(135deg, #f97316 0%, #db2777 55%, #7c3aed 100%)" },
  { id: "ocean", label: "Oceano", css: "linear-gradient(135deg, #0ea5e9 0%, #2563eb 50%, #1e3a8a 100%)" },
  { id: "forest", label: "Floresta", css: "linear-gradient(135deg, #22c55e 0%, #15803d 55%, #064e3b 100%)" },
  { id: "dusk", label: "Crepúsculo", css: "linear-gradient(135deg, #f472b6 0%, #8b5cf6 50%, #1e1b4b 100%)" },
  { id: "peach", label: "Pêssego", css: "linear-gradient(135deg, #fde68a 0%, #fca5a5 50%, #f9a8d4 100%)" },
  { id: "mint", label: "Menta", css: "linear-gradient(135deg, #a7f3d0 0%, #67e8f9 50%, #a5b4fc 100%)" },
  { id: "graphite", label: "Grafite", css: "linear-gradient(135deg, #4b5563 0%, #1f2937 60%, #0f172a 100%)" },
];

export function coverColor(cover: string): string {
  const id = cover.startsWith("color:") ? cover.slice(6) : "";
  return (COVER_GALLERY.find((c) => c.id === id) ?? COVER_GALLERY[0])!.css;
}
