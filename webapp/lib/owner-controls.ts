import { execFile } from "node:child_process";
import { appendFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { localIso } from "./local-time.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { LAUNCHD } from "./ext-launchd.ts";

const run = promisify(execFile);

// The same two types as lib/world-panel.ts (the box's confirm text lives there, with no Node imports, for the browser).
export type Action = "pause" | "resume" | "stop" | "start" | "bringback" | "wake";
export type PauseFor = "30m" | "2h" | "tomorrow";
type Result = { ok: boolean; text: string };


/** When a pause ends: in 30 minutes, in 2 hours, or tomorrow at 07:00. */
export function pauseUntil(choice: PauseFor, now: number): string {
  if (choice === "30m") return localIso(now + 30 * 60e3);
  if (choice === "2h") return localIso(now + 2 * 3600e3);
  const d = new Date(now);
  return localIso(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 7, 0, 0).getTime());
}

const exists = (p: string) => stat(p).then(() => true, () => false);

async function script(scripts: string, name: string, slug: string, timeoutMs: number): Promise<Result> {
  try {
    const { stdout, stderr } = await run("/bin/sh", [path.join(scripts, name), slug], { timeout: timeoutMs, maxBuffer: 1 << 20 });
    return { ok: true, text: `${stdout}${stderr}`.trim() };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, text: `${e.stdout ?? ""}${e.stderr ?? ""}`.trim() || (e.message ?? "the script failed") };
  }
}

type Ctx = {
  slug: string;
  ws: string;
  scripts: string;
  log: string;
  who: string;
  now?: number;
  agents?: string; // ~/Library/LaunchAgents (a folder of fakes in the tests)
  alive?: (slug: string) => Promise<boolean>; // is its run loop running (pgrep in real use)
};

/** Whether the bot's run loop is running, asked a few times over `waitMs` (a restart takes a few seconds). */
async function loopAlive(ctx: Ctx, waitMs: number): Promise<boolean> {
  const check =
    ctx.alive ??
    ((slug: string) =>
      run("/usr/bin/pgrep", ["-f", `bots/${slug}/config.toml run`]).then(
        () => true,
        () => false,
      ));
  const end = Date.now() + waitMs;
  for (;;) {
    if (await check(ctx.slug)) return true;
    if (Date.now() >= end) return false;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

const TEMPLATE_BOTS = ["lead-gen", "research-analyst", "package-designer", "lead-enricher", "outreach-writer", "the-ceo", "scout"];

/** Recreate a retired bot's two launch agents from another bot's: the label and folder swapped. The plists stay unloaded
 *  (enable-bot.sh loads them). Throws a plain reason when no template is found. */
async function recreateAgents(ctx: Ctx): Promise<string> {
  const dir = ctx.agents ?? path.join(process.env.HOME ?? "", "Library", "LaunchAgents");
  const have = new Set(await readdir(/*turbopackIgnore: true*/ dir).catch(() => [] as string[]));
  const src = TEMPLATE_BOTS.find((b) => b !== ctx.slug && have.has(`${LAUNCHD}.bot.${b}.plist`) && have.has(`${LAUNCHD}.data.${b}.plist`));
  if (!src) throw new Error("no other bot's launch agents to copy from");
  const made: string[] = [];
  for (const kind of ["bot", "data"]) {
    const target = path.join(dir, `${LAUNCHD}.${kind}.${ctx.slug}.plist`);
    if (have.has(path.basename(target))) continue;
    const text = (await readFile(path.join(dir, `${LAUNCHD}.${kind}.${src}.plist`), "utf8"))
      .split(`${LAUNCHD}.bot.${src}`).join(`${LAUNCHD}.bot.${ctx.slug}`)
      .split(`${LAUNCHD}.data.${src}`).join(`${LAUNCHD}.data.${ctx.slug}`)
      .split(`/bots/${src}/`).join(`/bots/${ctx.slug}/`);
    if (text.includes(`/bots/${src}/`) || !text.includes(`/bots/${ctx.slug}/`)) throw new Error(`the copy of ${src}'s ${kind} plist still names ${src}`);
    await writeFile(target, text);
    made.push(path.basename(target));
  }
  return made.length ? `recreated ${made.join(", ")} from ${src}'s` : "launch agents already there";
}

export function ownerStopLine(reason: string, now: number): string {
  return `Owner: ${reason || `stopped from the dashboard ${localIso(now).slice(11, 16)}`}`;
}

/** Start: remove STOP, enable, restart, then check the loop; on failure put the same STOP back and say why. */
async function start(ctx: Ctx): Promise<Result> {
  const stop = path.join(ctx.ws, "STOP");
  const was = await readFile(stop, "utf8").catch(() => "");
  await rm(stop, { force: true });
  const e = await script(ctx.scripts, "enable-bot.sh", ctx.slug, 30_000);
  const fail = async (why: string, more = ""): Promise<Result> => {
    await writeFile(stop, was || ownerStopLine("", ctx.now ?? Date.now()) + "\n");
    return { ok: false, text: `did not start: ${why}. STOP put back.${more ? ` ${more}` : ""}` };
  };
  if (!e.ok) return fail("enable-bot.sh failed", e.text);
  if (/no plists found/.test(e.text)) return fail(`it has no launch agents (no ${LAUNCHD}.bot.${ctx.slug} plist)`);
  // restart-bot.sh waits up to 120 s for a loop to exit, then 15 s more: give it the time
  const r = await script(ctx.scripts, "restart-bot.sh", ctx.slug, 160_000);
  if (!r.ok) return fail("restart-bot.sh failed", r.text);
  if (!(await loopAlive(ctx, 12_000))) return fail("no run loop is running after the restart", [e.text, r.text].join(" · "));
  return { ok: true, text: [e.text, r.text, "run loop alive"].filter(Boolean).join(" · ") };
}

/** Do one action and log it; the result line is what happened (the scripts' output for stop and start). */
export async function control(ctx: Ctx, action: Action, opts: { choice?: PauseFor; reason?: string; via?: string } = {}): Promise<Result & { until?: string }> {
  const now = ctx.now ?? Date.now();
  let reason = (opts.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  let res: Result & { until?: string };
  if (action === "pause") {
    const until = pauseUntil(opts.choice ?? "2h", now).slice(0, 16);
    await writeFile(path.join(ctx.ws, "PAUSE"), until);
    res = { ok: true, text: `Paused until ${until.replace("T", " ").slice(5, 16)}.`, until };
  } else if (action === "resume") {
    await rm(path.join(ctx.ws, "PAUSE"), { force: true });
    res = { ok: true, text: "Pause lifted; it picks up on its next step." };
  } else if (action === "stop") {
    reason = ownerStopLine(reason, now); // the STOP file and the log say the same
    await writeFile(path.join(ctx.ws, "STOP"), `${reason}\n`);
    const d = await script(ctx.scripts, "disable-bot.sh", ctx.slug, 30_000);
    res = { ok: d.ok, text: `STOP written. ${d.text}`.trim() };
  } else if (action === "wake") {
    const rest = await readFile(path.join(ctx.ws, "rest-until.json"), "utf8").then((t) => JSON.parse(t) as { until?: string }, () => null);
    const until = rest?.until ? new Date(rest.until).getTime() : NaN;
    if (await exists(path.join(ctx.ws, "STOP"))) res = { ok: false, text: "It is stopped: use Start." };
    else if (!(Number.isFinite(until) && until > now)) res = { ok: false, text: "It is not resting." };
    else {
      // lift-rest.sh restarts it through restart-bot.sh, which waits up to 200 s for the loop to finish its call
      const r = await script(ctx.scripts, "lift-rest.sh", ctx.slug, 240_000);
      res = { ok: r.ok, text: r.ok ? `Woken: ${r.text}` : `did not wake: ${r.text}` };
    }
  } else if (action === "start") {
    if (await exists(path.join(ctx.ws, "..", "RETIRED.md"))) res = { ok: false, text: "It is retired: use Bring back." };
    else if (!(await exists(path.join(ctx.ws, "STOP")))) res = { ok: false, text: "It is not stopped." };
    else res = await start(ctx);
  } else {
    // bring back a retired bot
    const retired = path.join(ctx.ws, "..", "RETIRED.md");
    if (!(await exists(retired))) res = { ok: false, text: "It is not retired." };
    else {
      try {
        const made = await recreateAgents(ctx);
        await writeFile(path.join(ctx.ws, "STOP"), `${ownerStopLine("bring back", now)}\n`); // start() removes it again
        const st = await start(ctx);
        if (st.ok) await rename(retired, path.join(ctx.ws, "..", `RETIRED-until-${localIso(now).slice(0, 10)}.md`));
        res = { ok: st.ok, text: `${made}. ${st.text}` };
      } catch (err) {
        res = { ok: false, text: `did not bring it back: ${err instanceof Error ? err.message : String(err)}` };
      }
    }
  }
  await mkdir(path.dirname(ctx.log), { recursive: true });
  await appendFile(ctx.log, JSON.stringify({ who: ctx.who, bot: ctx.slug, action, ...(opts.choice && action === "pause" ? { for: opts.choice } : {}), reason, ...(opts.via ? { via: opts.via.slice(0, 200) } : {}), ts: localIso(now), ok: res.ok, result: res.text.slice(0, 500) }) + "\n");
  return res;
}
