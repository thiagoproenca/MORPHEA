import { describe, expect, it } from "vitest";
import { EventBus } from "../src/events";

type Events = { ping: { n: number } };

describe("EventBus", () => {
  it("entrega o evento a todos os ouvintes", () => {
    const bus = new EventBus<Events>();
    const got: number[] = [];
    bus.on("ping", (p) => got.push(p.n));
    bus.on("ping", (p) => got.push(p.n * 10));
    bus.emit("ping", { n: 2 });
    expect(got).toEqual([2, 20]);
  });

  it("para de entregar depois de cancelar a inscrição", () => {
    const bus = new EventBus<Events>();
    const got: number[] = [];
    const off = bus.on("ping", (p) => got.push(p.n));
    off();
    bus.emit("ping", { n: 1 });
    expect(got).toEqual([]);
  });

  it("um ouvinte com erro não impede os outros", () => {
    const errors: unknown[] = [];
    const bus = new EventBus<Events>((e) => errors.push(e));
    const got: number[] = [];
    bus.on("ping", () => {
      throw new Error("falhou");
    });
    bus.on("ping", (p) => got.push(p.n));
    bus.emit("ping", { n: 3 });
    expect(got).toEqual([3]);
    expect(errors).toHaveLength(1);
  });
});
