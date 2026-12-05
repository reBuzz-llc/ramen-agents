import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { pctText } from "../lib/format.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { hhmmOf, localHhmm, localIso } from "../lib/local-time.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { resolvedLine } from "../lib/alert-words.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { pct } from "../lib/models-quality.ts";

test("hhmmOf is the old iso.slice(11, 16), on good and odd text", () => {
  const old = (iso: string) => iso.slice(11, 16);
  for (const s of ["2026-11-24T21:05:00", "2026-11-24T21:05", "", "short", "2026-11-24 09:30:11"]) assert.equal(hhmmOf(s), old(s));
});

test("board's hhmm(ms) is the old localIso(ms).slice(11, 16)", () => {
  for (const ms of [0, 1764000000000, Date.now(), Number.NaN]) assert.equal(hhmmOf(localIso(ms)), localIso(ms).slice(11, 16));
});

test("localHhmm is the old local HH:MM with a blank for text that is not a date", () => {
  const old = (at: string) => {
    const d = new Date(at);
    return Number.isNaN(d.getTime()) ? "" : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };
  for (const s of ["2026-11-24T21:05:00", "2026-11-24T00:07:00Z", "2026-01-01", "", "nope", "2026-13-45"]) assert.equal(localHhmm(s), old(s));
});

test("the answered-again line prints what it printed", () => {
  const oldBy = (at: string) => {
    const d = new Date(at);
    return Number.isNaN(d.getTime()) ? "" : ` by ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };
  for (const at of ["2026-11-24T21:05:00", "bad", ""]) {
    assert.equal(resolvedLine({ at, downMin: 12 }), `Answered again${oldBy(at)}, down about 12 minutes`);
  }
});

test("localIso is the old localStamp of decision-again and site-focus, and of both on every number", () => {
  const oldStamp = (t: number) => {
    const d = new Date(t);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  };
  for (const t of [0, 1764000000000, Date.now(), 1762000000000 + 3600e3 * 5, Number.NaN]) assert.equal(localIso(t), oldStamp(t));
});

test("pctText is the old models-quality pct and the old family-board pct", () => {
  const oldQuality = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);
  const oldBoard = (x: number) => `${Math.round(x * 100)}%`;
  for (const v of [null, 0, 0.004, 0.005, 0.125, 0.5, 1, 1.5, -0.2, Number.NaN]) {
    assert.equal(pctText(v), oldQuality(v));
    assert.equal(pct(v), oldQuality(v));
    if (v !== null) assert.equal(pctText(v), oldBoard(v));
  }
});
