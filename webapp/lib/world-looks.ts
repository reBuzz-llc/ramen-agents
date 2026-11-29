// Each member's look and personality in the lakeside world.
// Pure, so the tests read it.

export type Accessory = "crown" | "cap" | "glasses" | "headphones" | "bow" | "beanie" | "flower";
export type Look = { shirt: string; hair: string; skin: string; accessory: Accessory };

const ACCESSORIES: Accessory[] = ["crown", "cap", "glasses", "headphones", "bow", "beanie", "flower"];
const CROWNED = "the-ceo";
const NOT_CROWN = ACCESSORIES.filter((a) => a !== "crown");
const HAIR = ["#1c1c1c", "#2b1d14", "#3a2a20", "#6b3e1f", "#7a4b2a", "#8a5a32", "#a0522d", "#e3c16f"];
const SKIN = ["#f3d0b4", "#f1c7a3", "#e8b58f", "#e2b08b", "#e0a77f", "#caa07c", "#c98b62", "#b07a55", "#a8724c"];
const hex = (h: number, s: number, l: number) => {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))).toString(16).padStart(2, "0");
  return `#${f(0)}${f(8)}${f(4)}`;
};
const hashOf = (slug: string) => {
  let h = 0;
  for (const c of slug) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
};

// The family the looks are spread over (the board's members, stopped ones too): their shirts evenly round the colour
// wheel in an order seeded by their names (eight members: 45 degrees apart), and the accessories dealt in a second seeded
// order, so no two look alike (seeded only: with names alone the CEO and Lead Gen both came out teal). Set by the views
// that draw members; a name outside the family keeps its own seeded look.
let family: string[] = [];
let given = new Map<string, { hue: number; acc: Accessory }>();
export function setFamily(slugs: readonly string[]): void {
  const next = [...new Set(slugs)].sort();
  if (next.join("|") === family.join("|")) return;
  family = next;
  given = new Map();
  const by = (n: number) => [...family].sort((a, b) => seeded(hashOf(a), n) - seeded(hashOf(b), n));
  const hueOrder = by(0), accOrder = by(3);
  const acc = new Map<string, Accessory>(accOrder.map((s, i) => [s, s === CROWNED ? "crown" : ACCESSORIES[i % ACCESSORIES.length]]));
  // whoever else was dealt the crown takes the accessory the fewest others wear (a tie seeded by its name); the rest keep theirs
  for (const s of accOrder) {
    if (s === CROWNED || acc.get(s) !== "crown") continue;
    const worn = (a: Accessory) => [...acc].filter(([o, x]) => o !== s && x === a).length;
    acc.set(s, [...NOT_CROWN].sort((a, b) => worn(a) - worn(b) || seeded(hashOf(s + a), 5) - seeded(hashOf(s + b), 5))[0]);
  }
  for (const slug of family) given.set(slug, { hue: (hueOrder.indexOf(slug) * 360) / family.length, acc: acc.get(slug)! });
}

/** A member's look, seeded by its name: its shirt's hue (mid-dark, so the figure reads), its hair, skin and accessory;
 *  within the family, spread so none look alike. */
export function lookOf(slug: string): Look {
  const h = hashOf(slug);
  const pick = <T,>(xs: readonly T[], n: number) => xs[Math.floor(seeded(h, n) * xs.length) % xs.length];
  const g = given.get(slug);
  const hue = g ? g.hue : seeded(h, 0) * 360;
  const own = pick(ACCESSORIES, 3);
  const accessory = slug === CROWNED ? "crown" : g ? g.acc : own === "crown" ? pick(NOT_CROWN, 4) : own;
  return { shirt: hex(hue + 10, 0.5, 0.42), hair: pick(HAIR, 1), skin: pick(SKIN, 2), accessory };
}


/** A small seeded generator (mulberry32): the same seed and draw number give the same number in [0, 1). */
export function seeded(seed: number, n: number): number {
  let a = (seed + Math.imul(n + 1, 0x9e3779b9)) >>> 0;
  a = (a + 0x6d2b79f5) >>> 0;
  let t = Math.imul(a ^ (a >>> 15), a | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
