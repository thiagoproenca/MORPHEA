/**
 * Versão da API de plugins (ADR-015). Só o que esta API exporta é garantido;
 * o resto do código pode mudar sem quebrar plugins.
 *
 * Regra de compatibilidade (semver): um plugin declara a versão mínima que usa.
 * - Antes da 1.0, mudar o número do meio é mudança incompatível: 0.1.x não roda na 0.2.
 * - Depois da 1.0, só o primeiro número quebra: 1.2 roda na 1.5, não na 2.0.
 */
export const PLUGIN_API_VERSION = "0.2.10";

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

export function parseVersion(version: string): [number, number, number] | null {
  const m = SEMVER.exec(version);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** true se um plugin que pede `minimum` roda na API `current`. */
export function isApiCompatible(minimum: string, current: string = PLUGIN_API_VERSION): boolean {
  const min = parseVersion(minimum);
  const cur = parseVersion(current);
  if (!min || !cur) return false;
  if (min[0] !== cur[0]) return false;
  if (cur[0] === 0) return min[1] === cur[1] && min[2] <= cur[2];
  if (min[1] !== cur[1]) return min[1] < cur[1];
  return min[2] <= cur[2];
}
