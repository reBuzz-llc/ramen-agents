// Run: npm test. Every file the package scripts run and every repository path README.md names is in this tree, so no
// script or line of the README points at a file that did not ship.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const WEBAPP = path.join(import.meta.dirname, "..");
const exists = (rel: string) => existsSync(path.join(WEBAPP, rel)) || existsSync(path.join(WEBAPP, "..", rel));

test("every file a package script runs is here", () => {
  const scripts = (JSON.parse(readFileSync(path.join(WEBAPP, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
  const missing = Object.entries(scripts).flatMap(([name, cmd]) =>
    [...cmd.matchAll(/(?:^|\s)((?:scripts|tests)\/[\w./-]+\.(?:mjs|js|ts|py|sh))/g)].map((m) => m[1]).filter((f) => !exists(f)).map((f) => `${name}: ${f}`),
  );
  assert.deepEqual(missing, []);
});

test("every repository path README.md names is here", () => {
  const readme = path.join(WEBAPP, "README.md");
  if (!existsSync(readme)) return;
  const text = readFileSync(readme, "utf8");
  const named = [...text.matchAll(/`((?:app|lib|scripts|tests|docs|public)\/[\w./[\]-]+|[\w-]+\.md)`/g)].map((m) => m[1].replace(/[.,;:]$/, ""));
  const missing = [...new Set(named)].filter((f) => !/[*<>]/.test(f) && !exists(f));
  assert.deepEqual(missing, []);
});
