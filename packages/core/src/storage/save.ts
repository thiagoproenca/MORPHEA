/**
 * Estado do salvamento automático de um Space (Arquitetura > Salvamento).
 *
 * - "saved":   tudo o que foi editado já está gravado no armazenamento.
 * - "pending": há edições esperando o intervalo de salvamento.
 * - "saving":  uma gravação está em andamento.
 * - "error":   a última gravação falhou; as edições continuam pendentes e
 *              o salvamento tenta de novo sozinho.
 *
 * A Information Bar mostra "Salvo" para "saved", "Salvando" para "pending" e
 * "saving", e um aviso de erro para "error". O texto fica no shell.
 */
export type SaveState = "saved" | "pending" | "saving" | "error";

export interface SaveEvents extends Record<string, unknown> {
  "save.state": { state: SaveState; error?: unknown };
}
