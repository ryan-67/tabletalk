import { describe, expect, it } from "vitest";
import { mulberry32, seedFrom, shuffle } from "../src/engine/rng.ts";

describe("rng", () => {
  it("repeats the same stream for the same seed", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const left = Array.from({ length: 8 }, () => a());
    const right = Array.from({ length: 8 }, () => b());
    expect(left).toEqual(right);
  });

  it("parses numeric seeds and hashes words", () => {
    expect(seedFrom("42")).toBe(42);
    expect(seedFrom(42)).toBe(42);
    expect(seedFrom("lantern")).toBe(seedFrom("lantern"));
    expect(seedFrom("lantern")).not.toBe(seedFrom("wick"));
  });

  it("shuffles deterministically", () => {
    const items = ["a", "b", "c", "d", "e"];
    expect(shuffle(items, mulberry32(7))).toEqual(shuffle(items, mulberry32(7)));
  });
});
