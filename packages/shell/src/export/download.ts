/** Baixa um arquivo pelo navegador: o padrão quando o app não sabe salvar sozinho. */
export async function downloadFile(name: string, data: Uint8Array, mimeType: string): Promise<boolean> {
  const url = URL.createObjectURL(new Blob([data.slice()], { type: mimeType }));
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.style.display = "none";
    document.body.append(link);
    link.click();
    link.remove();
  } finally {
    // O download já começou; o endereço pode ir embora logo depois.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  return true;
}
