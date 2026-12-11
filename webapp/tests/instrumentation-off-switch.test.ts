// Run: npm test. DASHBOARD_NO_BACKGROUND=1 (set by npm run page-look) makes register() in instrumentation.ts start nothing:
// no alert watcher, no usage recorder, no warm-up. Only the "on" case calls register(), so no real watcher starts here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const FILE = new URL("../instrumentation.ts", import.meta.url);
const flags = () => {
  const g = globalThis as { __alertWatcher?: boolean; __usageRecorder?: boolean; __warmStarted?: boolean };
  return [g.__alertWatcher, g.__usageRecorder, g.__warmStarted];
};

test("with the switch on, register() returns and starts no job", async () => {
  const keep = { rt: process.env.NEXT_RUNTIME, off: process.env.DASHBOARD_NO_BACKGROUND };
  process.env.NEXT_RUNTIME = "nodejs";
  process.env.DASHBOARD_NO_BACKGROUND = "1";
  try {
    assert.deepEqual(flags(), [undefined, undefined, undefined]);
    const before = process.getActiveResourcesInfo().filter((r) => r === "Timeout").length;
    // @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
    const { register } = await import("../instrumentation.ts");
    assert.equal(await register(), undefined);
    // the jobs set these flags the first thing they do, and the watcher and recorder each start an interval
    assert.deepEqual(flags(), [undefined, undefined, undefined]);
    assert.equal(process.getActiveResourcesInfo().filter((r) => r === "Timeout").length, before);
  } finally {
    if (keep.rt === undefined) delete process.env.NEXT_RUNTIME;
    else process.env.NEXT_RUNTIME = keep.rt;
    if (keep.off === undefined) delete process.env.DASHBOARD_NO_BACKGROUND;
    else process.env.DASHBOARD_NO_BACKGROUND = keep.off;
  }
});

test("the guard is the first statement of the nodejs branch, before any job is imported", () => {
  const src = readFileSync(FILE, "utf8");
  const branch = src.split('if (process.env.NEXT_RUNTIME === "nodejs") {')[1];
  assert.ok(branch, "the nodejs branch is there");
  const code = branch.split("\n").filter((l) => l.trim() && !l.trim().startsWith("//"));
  assert.equal(code[0].trim(), 'if (process.env.DASHBOARD_NO_BACKGROUND === "1") return;');
  const guardAt = src.indexOf("DASHBOARD_NO_BACKGROUND");
  for (const job of ["startAlertWatcher", "startUsageRecorder", "startWarm"]) {
    assert.ok(src.indexOf(job) > guardAt, `${job} comes after the guard`);
  }
});
