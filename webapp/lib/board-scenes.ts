
type Fx = { scenes?: unknown[]; scenesKey?: string };
type WithFx = { effects?: Fx | null };
export type HeldScenes = { key: string; scenes: unknown[] };

/** A short key for a list of scenes, from its exact JSON: any change to a scene or to their order changes it. */
export function scenesKey(scenes: unknown): string {
  const text = JSON.stringify(scenes) ?? "";
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${(b >>> 0).toString(36)}${(a >>> 0).toString(36)}-${text.length.toString(36)}`;
}

/** The poll's answer, on a copy: always the key, and the list unless the page already holds this one. */
export function boardForPoll<B extends WithFx>(board: B, held: string | null): B {
  const fx = board.effects;
  if (!fx?.scenes) return board;
  const key = scenesKey(fx.scenes);
  if (held !== key) return { ...board, effects: { ...fx, scenesKey: key } };
  const rest = { ...fx, scenesKey: key };
  delete rest.scenes;
  return { ...board, effects: rest };
}

/** The list a board carries, with its key; null when it carries none. */
export function heldFrom(board: WithFx | null | undefined): HeldScenes | null {
  const fx = board?.effects;
  return fx?.scenes ? { key: fx.scenesKey ?? scenesKey(fx.scenes), scenes: fx.scenes } : null;
}

/** The poll's path for the list this page holds. */
export const boardPath = (held: HeldScenes | null) => (held ? `board?scenes=${encodeURIComponent(held.key)}` : "board");

/** A polled board with the held list put back where the answer left it out, so every reader of `effects.scenes` is unchanged. */
export function withScenes<B extends WithFx>(board: B | null, held: HeldScenes | null): B | null {
  const fx = board?.effects;
  if (!board || !fx || fx.scenes || !held) return board;
  return { ...board, effects: { ...fx, scenes: held.scenes } };
}
