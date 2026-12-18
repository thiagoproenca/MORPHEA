/**
 * IDs estáveis do MORPHÈA (ULID): 26 caracteres, ordenáveis pelo tempo de criação.
 * Um ID nunca muda ao renomear ou mover um objeto, então links e referências
 * continuam válidos (Modelo de domínio > Identidade).
 */

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford base32
const TIME_LENGTH = 10;
const RANDOM_LENGTH = 16;
const MAX_TIME = 2 ** 48 - 1;
const ULID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;

export interface UlidOptions {
  /** Relógio em milissegundos. Padrão: Date.now. */
  now?: () => number;
  /** Fonte de bytes aleatórios. Padrão: crypto.getRandomValues. */
  random?: (length: number) => Uint8Array;
}

function defaultRandom(length: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(length));
}

function encodeTime(time: number): string {
  if (!Number.isInteger(time) || time < 0 || time > MAX_TIME) {
    throw new RangeError(`Tempo inválido para ULID: ${time}`);
  }
  let out = "";
  let rest = time;
  for (let i = 0; i < TIME_LENGTH; i++) {
    out = ALPHABET.charAt(rest % 32) + out;
    rest = Math.floor(rest / 32);
  }
  return out;
}

/**
 * Cria um gerador de ULID monotônico: IDs gerados no mesmo milissegundo
 * continuam em ordem crescente.
 */
export function createUlidGenerator(options: UlidOptions = {}): () => string {
  const now = options.now ?? Date.now;
  const random = options.random ?? defaultRandom;
  let lastTime = -1;
  let lastDigits: number[] = [];

  return function ulid(): string {
    const time = now();
    let digits: number[];
    if (time === lastTime) {
      digits = increment(lastDigits);
    } else {
      const bytes = random(RANDOM_LENGTH);
      digits = Array.from(bytes, (b) => b & 31);
    }
    lastTime = time;
    lastDigits = digits;
    return encodeTime(time) + digits.map((d) => ALPHABET.charAt(d)).join("");
  };
}

function increment(digits: number[]): number[] {
  const next = digits.slice();
  for (let i = next.length - 1; i >= 0; i--) {
    const d = next[i] ?? 0;
    if (d < 31) {
      next[i] = d + 1;
      return next;
    }
    next[i] = 0;
  }
  throw new RangeError("Limite de ULIDs no mesmo milissegundo esgotado");
}

/** Gerador padrão, compartilhado pelo app. */
export const ulid = createUlidGenerator();

export function isUlid(value: string): boolean {
  return ULID_PATTERN.test(value);
}

/** Milissegundo de criação codificado no ULID. */
export function ulidTime(id: string): number {
  if (!isUlid(id)) throw new TypeError(`ULID inválido: ${id}`);
  let time = 0;
  for (let i = 0; i < TIME_LENGTH; i++) {
    time = time * 32 + ALPHABET.indexOf(id.charAt(i));
  }
  return time;
}
