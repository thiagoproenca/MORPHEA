/**
 * Chaves de ordenação fracionárias (base 62).
 *
 * Cada item da árvore guarda uma chave de texto; a ordem entre irmãos é a ordem
 * alfabética dessas chaves. Inserir entre dois itens gera uma chave nova entre
 * as duas, sem renumerar os outros. Isso evita conflitos quando dois
 * computadores reordenam a mesma pasta ao mesmo tempo.
 */

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE = DIGITS.length;

function digitValue(char: string): number {
  const value = DIGITS.indexOf(char);
  if (value < 0) throw new TypeError(`Caractere inválido em chave de ordem: "${char}"`);
  return value;
}

export function isValidOrderKey(key: string): boolean {
  if (key.length === 0 || key.endsWith("0")) return false;
  for (const char of key) if (!DIGITS.includes(char)) return false;
  return true;
}

function midpoint(a: string, b: string | null): string {
  if (b !== null && a >= b) throw new RangeError(`Chaves fora de ordem: "${a}" >= "${b}"`);
  if (a.endsWith("0") || (b !== null && b.endsWith("0"))) {
    throw new RangeError("Chave de ordem não pode terminar em 0");
  }
  if (b !== null) {
    let n = 0;
    while ((a.charAt(n) || "0") === b.charAt(n)) n++;
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
  }
  const low = a.length > 0 ? digitValue(a.charAt(0)) : 0;
  const high = b !== null ? digitValue(b.charAt(0)) : BASE;
  if (high - low > 1) return DIGITS.charAt(Math.round((low + high) / 2));
  if (b !== null && b.length > 1) return b.slice(0, 1);
  return DIGITS.charAt(low) + midpoint(a.slice(1), null);
}

/**
 * Chave estritamente entre `before` e `after`.
 * `null` significa "sem vizinho" daquele lado (início ou fim da lista).
 */
export function keyBetween(before: string | null, after: string | null): string {
  if (before !== null && !isValidOrderKey(before)) {
    throw new TypeError(`Chave de ordem inválida: "${before}"`);
  }
  if (after !== null && !isValidOrderKey(after)) {
    throw new TypeError(`Chave de ordem inválida: "${after}"`);
  }
  return midpoint(before ?? "", after);
}
