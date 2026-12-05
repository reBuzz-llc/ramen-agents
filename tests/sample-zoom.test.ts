// The engine's photo viewer (tap a photo to enlarge it). Peek allows its exact text as a fourth inline script, at most one,
// and nothing else in its place.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkPage, isSliderScript, isZoomScript, pageCsp, RULES } from "@/lib/sample-page";

const read = (f: string) => JSON.parse(readFileSync(path.join(__dirname, "fixtures", f), "utf8")) as { current: string };
const ZOOM = read("zoom-script.json").current;
const SLIDER = read("slider-scripts.json").current;
const MENU = "document.querySelector('.menu').classList.toggle('open');";
const OPEN = "(function(){var t=document.querySelector('[data-hours]');if(t){document.querySelector('.open').textContent=new Date().getHours()>13&&t.dataset.hours?'Open now':'Closed now'}})();";
const sha = (s: string, as: "hex" | "base64" = "hex") => createHash("sha256").update(s, "utf8").digest(as);
const page = (...scripts: string[]) =>
  `<!doctype html><html lang="en"><head><title>G</title><style>img[data-zoom][role=button]{cursor:zoom-in}.zm{position:fixed;inset:0}</style></head><body><main><h1>Gamma Grill</h1><img data-zoom="own" src="photos/a.webp" alt="a bowl"><p class="open"></p><table data-hours="Mon-Sun 14:00-24:00"><tr><td>Mon-Sun 2PM-12AM</td></tr></table></main><footer>Gamma Grill</footer>${scripts.map((s) => `<script>${s}</script>`).join("")}</body></html>`;
const check = (...scripts: string[]) => checkPage(page(...scripts), { siteFacts: { hours: "Mon-Sun 2PM-12AM" } }, [], { names: ["a.webp"] });
const REFUSED = /scripts: at most four inline/;

describe("the engine's photo viewer", () => {
  it("the fixture is the text the rules name, and it neither calls out nor writes HTML", () => {
    expect(sha(ZOOM)).toBe(RULES.engine_zoom_script_sha256);
    expect(isZoomScript(ZOOM)).toBe(true);
    expect(isSliderScript(ZOOM)).toBe(false);
    expect(isZoomScript(SLIDER)).toBe(false);
    expect(ZOOM).not.toMatch(/fetch|XMLHttpRequest|WebSocket|sendBeacon|Storage|cookie|innerHTML|outerHTML|insertAdjacent|document\.write|eval|https?:/);
  });

  it("passes alone, and as the fourth beside the menu, the open-now badge and the slider; the page's CSP lets it run", () => {
    for (const set of [[ZOOM], [MENU, OPEN, SLIDER, ZOOM]]) {
      const r = check(...set);
      expect(r.ok, r.ok ? "" : r.error).toBe(true);
      if (r.ok) expect(pageCsp(r.html, "page")).toContain(sha(ZOOM, "base64"));
    }
  });

  it("the other three without it still pass", () => {
    const r = check(MENU, OPEN, SLIDER);
    expect(r.ok, r.ok ? "" : r.error).toBe(true);
  });

  it("two viewers, or a fifth script of any kind, are refused", () => {
    for (const set of [[ZOOM, ZOOM], [MENU, OPEN, SLIDER, ZOOM, ZOOM], [MENU, OPEN, SLIDER, ZOOM, MENU], [MENU, MENU, ZOOM], [SLIDER, SLIDER, ZOOM], [OPEN, OPEN, ZOOM]]) {
      const r = check(...set);
      expect(!r.ok && r.error).toMatch(REFUSED);
    }
  });

  it("a changed text does not get the viewer's place", () => {
    for (const other of [ZOOM.replace(">45", ">46"), `${ZOOM} `, ` ${ZOOM}`, `${ZOOM}fetch('https://example.com');`, ""]) expect(isZoomScript(other)).toBe(false);
    const beside = check(MENU, `${ZOOM} `);
    expect(!beside.ok && beside.error).toMatch(REFUSED);
    const alone = check(`${ZOOM} `);
    expect(!alone.ok && alone.error).toMatch(/menu's script is over/);
  });
});
