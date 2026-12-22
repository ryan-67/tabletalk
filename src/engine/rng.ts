/** Mulberry32. Same seed always yields the same stream. */
export function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedFrom(input: string | number): number {
  if (typeof input === "number" && Number.isFinite(input)) {
    return input >>> 0;
  }
  const text = String(input).trim();
  if (/^\d+$/.test(text)) {
    return Number(text) >>> 0;
  }
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const a = out[i]!;
    const b = out[j]!;
    out[i] = b;
    out[j] = a;
  }
  return out;
}

export function pick<T>(items: readonly T[], rng: () => number): T {
  if (items.length === 0) {
    throw new Error("pick() from empty list");
  }
  return items[Math.floor(rng() * items.length)]!;
}

export function chance(rng: () => number, p: number): boolean {
  return rng() < p;
}

export function forkSeed(seed: number, salt: number): number {
  return (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) + salt * 0xc2b2ae35) >>> 0;
}
