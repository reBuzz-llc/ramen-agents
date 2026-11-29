"use client";

import { useState } from "react";
import { sendJson } from "@/lib/client";
import type { HandKey } from "@/lib/find-keys";
import type { FindRow } from "@/lib/provider-finds";
import { RESTORE_LINE, TOOL_KEY_LINE } from "@/lib/provider-models";
import { Badge, buttonClass, Panel, Spinner } from "../../ui";

const field = "w-full min-w-0 rounded-lg bg-fill-3 px-3 py-2 text-base sm:text-sm text-ink placeholder:text-muted focus:ring-2 focus:ring-sys-blue/40 focus:outline-none";
type Sent = { ok?: boolean; error?: string; file?: string | null; ending?: string | null; slug?: string };
const post = (body: Record<string, unknown>) => sendJson<Sent>("/api/provider-finds", "POST", body);

/** Something the Scout never found: its name, what it is, its address and its key. */
export function AddByHand({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"model" | "tool">("model");
  const [endpoint, setEndpoint] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [error, setError] = useState("");
  const add = async () => {
    setBusy(true);
    setError("");
    setSaid("");
    const sent = await post({ action: "add-by-hand", name, kind, endpoint, key: key.trim() });
    setBusy(false);
    if (sent.ok && sent.body?.ok) {
      const what = sent.body.file ? `its key ending in ${sent.body.ending} is saved as ${sent.body.file}` : "no key saved yet: add one on its card";
      setSaid(`Added ${name.trim()}: ${what}. ${kind === "tool" ? TOOL_KEY_LINE : "No member calls it until it is wired into the chain; test it on its card below."}`);
      setName("");
      setEndpoint("");
      setKey("");
      onDone();
    } else setError(sent.body?.error ?? sent.error ?? "could not add it");
  };
  return (
    <Panel title="Add a provider or key by hand" hint="For something the Scout never found. It gets a card below like a find's; the key is saved in common-data/keys with owner-only permissions and is never shown again.">
      <details data-add-by-hand>
        <summary className="cursor-pointer text-xs font-semibold text-muted">Open the form</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <label className="block text-xs text-muted">
            Name
            <input className={`${field} mt-1`} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Pollinations" />
          </label>
          <label className="block text-xs text-muted">
            Kind
            <select className={`${field} mt-1`} value={kind} onChange={(e) => setKind(e.target.value as "model" | "tool")}>
              <option value="model">Model provider</option>
              <option value="tool">Tool (search, email, OCR…)</option>
            </select>
          </label>
          <label className="block text-xs text-muted sm:col-span-2">
            {kind === "model" ? "Endpoint (its API address, an OpenAI client's base_url)" : "Address (optional: its API or its site)"}
            <input className={`${field} mt-1 font-mono`} value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder="https://api.example.com/v1" />
          </label>
          <label className="block text-xs text-muted sm:col-span-2">
            API key (optional: you can add it on the card later)
            <input className={`${field} mt-1 font-mono`} type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste the key" />
          </label>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" className={buttonClass("tinted", "sm")} disabled={busy || name.trim().length < 2 || (kind === "model" && !endpoint.trim())} onClick={() => void add()}>
            {busy ? <Spinner small /> : null}
            Add
          </button>
          {kind === "tool" ? <span className="text-xs text-muted">{TOOL_KEY_LINE}</span> : null}
        </div>
        {said ? <p className="mt-2 text-xs text-ink" role="status">{said}</p> : null}
        {error ? <p className="mt-2 text-xs text-bad">{error}</p> : null}
      </details>
    </Panel>
  );
}

function HandKeyRow({ k, finds, onDone }: { k: HandKey; finds: { slug: string; name: string }[]; onDone: () => void }) {
  const [to, setTo] = useState(k.suggest ?? "");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"fix" | "attach" | null>(null);
  const [said, setSaid] = useState("");
  const [error, setError] = useState("");
  const run = async (what: "fix" | "attach") => {
    setBusy(what);
    setError("");
    const sent = await post(what === "fix" ? { action: "fix-permissions", slug: k.name } : { action: "attach-key", from: k.name, slug: to });
    setBusy(null);
    if (sent.ok && sent.body?.ok) {
      setSaid(what === "fix" ? "Permissions are 600 now." : `Renamed to ${sent.body.file}.`);
      onDone();
    } else setError(sent.body?.error ?? sent.error ?? "that did not work");
  };
  return (
    <li className="py-2.5 text-sm" data-hand-key={k.name}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-mono font-semibold text-ink">{k.file}</span>
        {k.mode ? <Badge tone="warn">permissions {k.mode}, should be 600</Badge> : null}
        {k.mode ? (
          <button type="button" className={buttonClass("gray", "sm")} disabled={busy !== null} onClick={() => void run("fix")}>
            {busy === "fix" ? <Spinner small /> : null}
            Fix permissions
          </button>
        ) : null}
        <button type="button" className="text-xs text-accent underline" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          Attach to a find…
        </button>
      </div>
      {open ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select className="max-w-full rounded-lg bg-fill-3 px-2 py-1.5 text-base text-ink sm:text-sm" value={to} onChange={(e) => setTo(e.target.value)} aria-label={`The find ${k.file} belongs to`}>
            <option value="">Pick the find…</option>
            {finds.map((f) => (
              <option key={f.slug} value={f.slug}>
                {f.name} ({f.slug}.key)
              </option>
            ))}
          </select>
          <button type="button" className={buttonClass("tinted", "sm")} disabled={busy !== null || !to} onClick={() => void run("attach")}>
            {busy === "attach" ? <Spinner small /> : null}
            Rename to its key name
          </button>
          <span className="text-xs text-muted">The file is renamed, not read; nothing is overwritten.</span>
        </div>
      ) : null}
      {said ? <p className="mt-1 text-xs text-ink" role="status">{said}</p> : null}
      {error ? <p className="mt-1 text-xs text-bad">{error}</p> : null}
    </li>
  );
}

/** Keys saved by hand: a .key file in common-data/keys that no provider, find, mark or code names. */
export function HandKeysPanel({ keys, finds, onDone }: { keys: HandKey[] | null | undefined; finds: { slug: string; name: string }[]; onDone: () => void }) {
  if (!keys?.length) return null;
  return (
    <Panel
      title={`Keys saved by hand (${keys.length})`}
      hint="Key files in common-data/keys that no provider, find, mark or code on this Mac names, so nothing knows what they are for. Attach one to its find and the card knows it; delete one you do not need on the Other tab."
    >
      <ul className="divide-y divide-line" data-hand-keys>
        {keys.map((k) => (
          <HandKeyRow key={k.name} k={k} finds={finds} onDone={onDone} />
        ))}
      </ul>
    </Panel>
  );
}

function RemovedRow({ f, onDone }: { f: FindRow; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [error, setError] = useState("");
  const restore = async () => {
    setBusy(true);
    setError("");
    const sent = await post({ action: "restore-key", slug: f.slug });
    setBusy(false);
    if (sent.ok && sent.body?.ok) {
      setSaid(`Restored as ${sent.body.file}.`);
      onDone();
    } else setError(sent.body?.error ?? sent.error ?? "could not restore it");
  };
  return (
    <li className="py-2.5 text-sm" data-removed={f.slug}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="font-semibold text-ink">{f.name}</span>
        <span className="text-xs text-muted">
          key deleted {f.removed?.at} · {f.removed?.file}
        </span>
        <button type="button" className={buttonClass("gray", "sm")} disabled={busy} onClick={() => void restore()}>
          {busy ? <Spinner small /> : null}
          Restore the key
        </button>
      </div>
      {f.removed?.note ? <p className="mt-0.5 text-xs break-words text-muted">Why it went: {f.removed.note}</p> : null}
      {said ? <p className="mt-0.5 text-xs text-ink" role="status">{said}</p> : null}
      {error ? <p className="mt-0.5 text-xs text-bad">{error}</p> : null}
    </li>
  );
}

/** Finds whose key was deleted on this Mac: not new, and not counted as new. */
export function RemovedPanel({ rows, onDone }: { rows: FindRow[]; onDone: () => void }) {
  if (!rows.length) return null;
  return (
    <Panel title={`Removed by you (${rows.length})`} hint={`Finds whose key was deleted here (it sits in common-data/keys/deleted). They are not new finds. ${RESTORE_LINE}`}>
      <ul className="divide-y divide-line">
        {rows.map((f) => (
          <RemovedRow key={f.slug} f={f} onDone={onDone} />
        ))}
      </ul>
    </Panel>
  );
}
