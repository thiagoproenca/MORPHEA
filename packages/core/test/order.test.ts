import { describe, expect, it } from "vitest";
import { isValidOrderKey, keyBetween } from "../src/order";

describe("keyBetween", () => {
  it("gera a primeira chave de uma lista vazia", () => {
    const key = keyBetween(null, null);
    expect(isValidOrderKey(key)).toBe(true);
  });

  it("gera chaves estritamente entre os vizinhos", () => {
    const a = keyBetween(null, null);
    const c = keyBetween(a, null);
    const b = keyBetween(a, c);
    expect(a < b && b < c).toBe(true);
    const first = keyBetween(null, a);
    expect(first < a).toBe(true);
  });

  it("aguenta muitas inserções sempre no mesmo ponto", () => {
    let low = keyBetween(null, null);
    const high = keyBetween(low, null);
    for (let i = 0; i < 200; i++) {
      const mid = keyBetween(low, high);
      expect(low < mid && mid < high).toBe(true);
      expect(isValidOrderKey(mid)).toBe(true);
      low = mid;
    }
  });

  it("mantém a ordem com inserções em posições aleatórias", () => {
    const keys: string[] = [keyBetween(null, null)];
    let seed = 7;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    for (let i = 0; i < 1000; i++) {
      const index = Math.floor(rand() * (keys.length + 1));
      const before = index > 0 ? (keys[index - 1] as string) : null;
      const after = index < keys.length ? (keys[index] as string) : null;
      const key = keyBetween(before, after);
      keys.splice(index, 0, key);
    }
    expect(keys).toEqual([...keys].sort());
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("rejeita chaves fora de ordem ou inválidas", () => {
    expect(() => keyBetween("b", "a")).toThrow();
    expect(() => keyBetween("a0", null)).toThrow();
    expect(() => keyBetween("a!", null)).toThrow();
  });
});
