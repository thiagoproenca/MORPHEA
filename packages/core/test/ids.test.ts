import { describe, expect, it } from "vitest";
import { createUlidGenerator, isUlid, ulid, ulidTime } from "../src/ids";

describe("ulid", () => {
  it("gera IDs de 26 caracteres no alfabeto Crockford", () => {
    const id = ulid();
    expect(id).toHaveLength(26);
    expect(isUlid(id)).toBe(true);
  });

  it("codifica o tempo de criação", () => {
    const next = createUlidGenerator({ now: () => 1_766_000_000_000 });
    expect(ulidTime(next())).toBe(1_766_000_000_000);
  });

  it("mantém ordem crescente dentro do mesmo milissegundo", () => {
    const next = createUlidGenerator({ now: () => 1000 });
    const ids = Array.from({ length: 500 }, () => next());
    const sorted = [...ids].sort();
    expect(ids).toEqual(sorted);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("ordena pelo tempo entre milissegundos diferentes", () => {
    let t = 1000;
    const next = createUlidGenerator({ now: () => t });
    const a = next();
    t = 1001;
    const b = next();
    expect(a < b).toBe(true);
  });

  it("rejeita textos que não são ULID", () => {
    expect(isUlid("abc")).toBe(false);
    expect(isUlid("01ARZ3NDEKTSV4RRFFQ69G5FAU")).toBe(false); // contém U
    expect(() => ulidTime("x")).toThrow();
  });
});
