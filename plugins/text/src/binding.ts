import type { Y } from "@morphea/plugin-api";

/**
 * Aplica ao `Y.Text` a diferença entre o texto antigo e o novo como uma única
 * troca: tudo entre o começo comum e o fim comum. Basta para a digitação
 * (que muda um trecho de cada vez) e mantém o histórico do Yjs pequeno.
 */
export function applyTextChange(text: Y.Text, before: string, after: string): void {
  if (before === after) return;
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  let endBefore = before.length;
  let endAfter = after.length;
  while (endBefore > start && endAfter > start && before.charCodeAt(endBefore - 1) === after.charCodeAt(endAfter - 1)) {
    endBefore--;
    endAfter--;
  }
  // Não corta um par de surrogates (emoji) ao meio.
  if (start > 0 && isHighSurrogate(before.charCodeAt(start - 1))) start--;
  if (endBefore < before.length && isLowSurrogate(before.charCodeAt(endBefore))) {
    endBefore++;
    endAfter++;
  }
  const doc = text.doc;
  const run = () => {
    if (endBefore > start) text.delete(start, endBefore - start);
    if (endAfter > start) text.insert(start, after.slice(start, endAfter));
  };
  if (doc) doc.transact(run, BINDING_ORIGIN);
  else run();
}

/** Origem das mudanças feitas pelo próprio editor, para não reaplicá-las na tela. */
export const BINDING_ORIGIN = Symbol("morphea.text.binding");

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/**
 * Nova posição de um índice depois de uma mudança vinda de fora (outra aba
 * do mesmo documento, outro computador), para o cursor não pular.
 */
export function transformIndex(index: number, delta: readonly { insert?: unknown; delete?: number; retain?: number }[]): number {
  let position = 0;
  let result = index;
  for (const op of delta) {
    if (op.retain !== undefined) position += op.retain;
    else if (op.delete !== undefined) {
      if (position < result) result -= Math.min(op.delete, result - position);
    } else if (typeof op.insert === "string") {
      if (position <= result) result += op.insert.length;
      position += op.insert.length;
    }
    if (position > result) break;
  }
  return result;
}
