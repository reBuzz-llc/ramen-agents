// Run: npm test. Who may change something here: every request passes proxy.ts first, and every address that writes asks,
// before anything else, whether the request comes from this dashboard's own page (lib/same-origin.ts). An address the
// agents write to (app/v1, where an install has them) asks for their key instead, before it reads what was sent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.join(import.meta.dirname, "..");
const files = (dir: string, end: RegExp): string[] =>
  readdirSync(path.join(ROOT, dir), { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && end.test(e.name)).map((e) => path.join(e.parentPath, e.name));
const read = (p: string) => readFileSync(p, "utf8");

test("every address that writes checks first that its own page is asking", () => {
  const CHECK = /^async function \w+\([^\n]*\{\n(?:\s*\/\/[^\n]*\n)*\s*if \(!\(await sameOrigin\(req\w*\)\)\) return /;
  const writers = files("app", /^route\.tsx?$/).flatMap((p) => {
    const src = read(p);
    return src.split(/^export (?=async function |function |const |let |\{|\*)/m).slice(1).filter((s) => /^[^\n(=]*\b(POST|PUT|PATCH|DELETE)\b|^\*/.test(s)).map((s) => {
      // `export const POST = (req: Request) => act(req).catch(...)`: act is the one that has to check
      const inner = /^const \w+ = \(req: Request\) =>\s+(\w+)\(req\)/.exec(s)?.[1];
      return { name: `${path.relative(ROOT, p)}: ${s.split("\n")[0].slice(0, 60)}`, body: inner ? src.slice(Math.max(0, src.indexOf(`async function ${inner}(`))) : s };
    });
  });
  assert.ok(writers.length > 10, "the writers are found");
  const keyed = (body: string) => /\n  const k = keyed\(req\);\n  if \("res" in k\) return k\.res;\n/.exec(body)?.index ?? Infinity;
  const read1st = (body: string) => { const i = body.search(/body\(req\)|req\.(json|text|formData)\(/); return i < 0 ? Infinity : i; };
  const ok = (w: { name: string; body: string }) => CHECK.test(w.body) || (w.name.startsWith("app/v1/") && keyed(w.body) < read1st(w.body));
  assert.deepEqual(writers.filter((w) => !ok(w)).map((w) => w.name), []);
});

test("no request goes round the door: proxy.ts has no list of exceptions, and nothing is a server action", () => {
  const door = read(path.join(ROOT, "proxy.ts"));
  assert.match(door, /await checkAccess\(request\.headers\)/);
  assert.doesNotMatch(door, /matcher|export const config/);
  assert.ok(!existsSync(path.join(ROOT, "middleware.ts")));
  assert.deepEqual(["app", "lib"].flatMap((d) => files(d, /\.tsx?$/)).filter((p) => /^\s*["']use server["']/m.test(read(p))).map((p) => path.relative(ROOT, p)), []);
});
