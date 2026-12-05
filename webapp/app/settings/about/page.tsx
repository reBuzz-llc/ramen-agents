import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { CODE_ROOT } from "@/lib/bots";
import { SettingsPage } from "../../settings-ui";
import { Panel } from "../../ui";
import { KitPanel } from "./ext-kit-panel";
import { SettingRow as Row } from "../../settings-ui";
import { ENGINE_REPO } from "@/lib/ext-about";
import { LAUNCHD } from "@/lib/ext-launchd";

export const metadata = { title: "About · Settings" };
export const dynamic = "force-dynamic";

const run = promisify(execFile);

async function version(pkg: string): Promise<string> {
  try {
    return JSON.parse(await readFile(path.join(process.cwd(), "node_modules", pkg, "package.json"), "utf8")).version;
  } catch {
    return "?";
  }
}

async function botCode() {
  try {
    const { stdout } = await run("/usr/bin/git", ["-C", CODE_ROOT, "log", "-1", "--format=%h|%s|%cr"], { timeout: 5000 });
    const [hash, subject, when] = stdout.trim().split("|");
    return { hash, subject, when };
  } catch {
    return null;
  }
}

export default async function AboutPage() {
  const [pkg, next, react, tailwind, code] = await Promise.all([
    readFile(path.join(process.cwd(), "package.json"), "utf8").then((t) => JSON.parse(t) as { name: string; version: string }),
    version("next"),
    version("react"),
    version("tailwindcss"),
    botCode(),
  ]);
  return (
    <SettingsPage title="About" subtitle="Versions and where things live">
      <Panel title="Dashboard">
        <div className="divide-y divide-line">
          <Row label="Version">{pkg.version}</Row>
          <Row label="Next.js · React · Tailwind">
            <span className="font-mono text-xs">
              {next} · {react} · {tailwind}
            </span>
          </Row>
          <Row label="Runs as">
            <span className="font-mono text-xs">{LAUNCHD}.bot-dashboard</span>
          </Row>
          <Row label="Logs">
            <span className="font-mono text-xs">~/bots/webapp/logs</span>
          </Row>
        </div>
      </Panel>

      <KitPanel />

      {code ? (
        <Panel title="Bot code">
          <div className="divide-y divide-line">
            <Row label="Folder">
              <span className="font-mono text-xs">~/Projects/bot</span>
            </Row>
            <Row label="Latest commit">
              <span className="font-mono text-xs">{code.hash}</span> · {code.when}
            </Row>
            <Row label="Message">{code.subject}</Row>
            <Row label="GitHub">
              <a href={ENGINE_REPO.url} className="text-accent hover:underline">
                {ENGINE_REPO.label}
              </a>
            </Row>
          </div>
        </Panel>
      ) : null}
    </SettingsPage>
  );
}
