"use client";
import { createContext, useContext, useState } from "react";
import { sendJson } from "@/lib/client";
import type { TestResult } from "@/lib/keys";
import { confirmBasis } from "@/lib/key-mark-status";
import type { Verdict } from "@/lib/provider-finds";
import { quickMark, SET_ON_DASHBOARD, TICK_LINE, TICK_WORDS } from "@/lib/provider-models";
import UnusableBox from "./unusable-box";
import { Badge, buttonClass, Spinner } from "../../ui";
import { PUBLIC_LIST } from "@/lib/ext-about";

const LEVEL_TONE = { works: "good", valid: "info", "no-quota": "warn", rejected: "bad", error: "bad", untested: "muted" } as const;
const BOX = "h-9 min-w-0 max-w-full rounded-md border border-line bg-transparent px-2.5 text-base text-ink sm:h-8 sm:text-sm";
const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]/g, "");

export const MarksContext = createContext<{ marks: Verdict[]; reload: () => void; tested?: () => void }>({ marks: [], reload: () => {} });

/** The owner's mark for a key, matched by key name or name (as the Finds tab matches). */
export function markFor(name: string, marks: Verdict[]): Verdict | null {
  const k = norm(name);
  return marks.find((v) => norm(v.slug) === k || norm(v.name) === k) ?? null;
}

/** `testable`: a model provider the bots know (the Test can call it); `file`: the key file on this Mac (Delete). */
export default function KeyRowActions({ name, kind, testable = false, file = null, savedAt = null, liveUsers = [], showUsers = true, addOnly = false }: { name: string; kind: string; testable?: boolean; file?: string | null; savedAt?: string | null; liveUsers?: string[]; showUsers?: boolean; addOnly?: boolean }) {
  const { marks, reload, tested } = useContext(MarksContext);
  const mark = markFor(name, marks);
  const [busy, setBusy] = useState<"test" | "usable" | "unusable" | null>(null);
  const [result, setResult] = useState<TestResult | null>(null);
  const [asking, setAsking] = useState<"usable" | "unusable" | null>(null);
  const [note, setNote] = useState(mark?.note ?? "");
  const [pub, setPub] = useState(!!mark?.public_note && mark?.listed !== false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [typed, setTyped] = useState("");
  const [gone, setGone] = useState("");
  const [pasting, setPasting] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [saved, setSaved] = useState("");
  const pasteable = !file || file.endsWith(".key");
  const savePasted = async () => {
    setBusy("test");
    setError("");
    const sent = await sendJson<{ ok?: boolean; file?: string; ending?: string; error?: string }>("/api/provider-finds", "POST", { action: "save", slug: name, key: newKey });
    setBusy(null);
    if (sent.ok && sent.body?.ok) {
      setSaved(`Saved the key ending in ${sent.body.ending} as ${sent.body.file}.`);
      setNewKey("");
      setPasting(false);
      tested?.();
    } else setError(sent.body?.error ?? sent.error ?? "could not save");
  };
  const del = async () => {
    setBusy("test");
    setError("");
    const sent = await sendJson<{ ok?: boolean; moved?: string; error?: string }>("/api/key-delete", "POST", { name, confirm: typed });
    setBusy(null);
    if (sent.ok && sent.body?.ok) {
      setGone(sent.body.moved ?? "");
      setDeleting(false);
      tested?.();
    } else setError(sent.body?.error ?? sent.error ?? "could not delete");
  };
  const test = async () => {
    setBusy("test");
    setError("");
    const sent = await sendJson<TestResult & { error?: string }>("/api/key-test", "POST", { name });
    if (sent.body?.level) {
      setResult(sent.body);
      tested?.();
    }
    else setError(sent.body?.error ?? sent.error ?? "the test did not run");
    setBusy(null);
  };
  const save = async (verdict: "usable" | "unusable") => {
    setBusy(verdict);
    setError("");
    const sent = await sendJson<{ ok?: boolean; error?: string }>("/api/provider-finds", "POST", {
      action: "mark", name: mark?.name ?? name, slug: mark?.slug ?? name, verdict, note, publicNote: pub, kind: mark?.kind ?? (/model/i.test(kind) ? "model" : "tool"),
    });
    setBusy(null);
    if (sent.ok && sent.body?.ok) {
      setAsking(null);
      reload();
    } else setError(sent.body?.error ?? sent.error ?? "could not save");
  };
  const undo = async () => {
    setBusy("test");
    setError("");
    const sent = await sendJson<{ ok?: boolean; error?: string }>("/api/provider-finds", "POST", { action: "undo-unusable", name: mark?.name ?? name, slug: mark?.slug ?? name });
    setBusy(null);
    if (sent.ok && sent.body?.ok) reload();
    else setError(sent.body?.error ?? sent.error ?? "could not undo");
  };
  if (addOnly && mark && mark.verdict !== "usable")
    return (
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs" data-no-key-mark>
        <span className="w-full whitespace-pre-wrap text-muted [overflow-wrap:anywhere]" data-mark-note>
          Marked {mark.verdict === "rejected" && !quickMark(mark) ? "declined" : "unusable"} {mark.decided_at.slice(5, 10)}
          {quickMark(mark) ? `, ${SET_ON_DASHBOARD}` : ""}
          {mark.note ? `: ${mark.note}` : ""}
        </span>
        {quickMark(mark) ? (
          <button type="button" className={buttonClass("gray", "sm")} disabled={busy !== null} onClick={() => void undo()}>
            Undo
          </button>
        ) : (
          <span className="w-full text-muted">To change it, open the Finds tab, under Marked unusable.</span>
        )}
        {error ? <span className="w-full text-[#d63b3b]">{error}</span> : null}
      </div>
    );
  if (addOnly)
    return (
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="w-full text-muted">Create a key on the provider&apos;s site, then add it here.</span>
        <button type="button" className={buttonClass("prominent", "sm")} disabled={busy !== null} onClick={() => setPasting((x) => !x)} aria-expanded={pasting}>
          Add key
        </button>
        <button type="button" className={buttonClass("gray", "sm")} disabled={busy !== null} onClick={() => setAsking(asking === "unusable" ? null : "unusable")} aria-expanded={asking === "unusable"}>
          Unusable
        </button>
        {asking === "unusable" ? (
          <UnusableBox
            count={1}
            body={{ action: "mark-no-key", slug: name, name, kind: /model/i.test(kind) ? "model" : "tool" }}
            hint={`Stops asking for a key.${PUBLIC_LIST ? " Never shown on the public free-API list;" : ""} no key or model chain changes.`}
            onDone={() => { setAsking(null); reload(); }}
            onCancel={() => setAsking(null)}
          />
        ) : null}
        {saved ? <span className="w-full text-muted">{saved}</span> : null}
        {pasting ? (
          <span className="flex w-full flex-wrap items-center gap-2">
            <input
              type="password"
              className={`${BOX} flex-[1_1_16rem] font-mono`}
              placeholder={`Paste the ${name} key`}
              value={newKey}
              onChange={(e) => setNewKey(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              autoFocus
              aria-label={`${name} key`}
            />
            <button type="button" className={buttonClass("prominent", "sm")} disabled={busy !== null || !/^[\x21-\x7e]{16,512}$/.test(newKey.trim())} onClick={() => void savePasted()}>
              Save key
            </button>
          </span>
        ) : null}
        {error ? <span className="w-full text-[#d63b3b]">{error}</span> : null}
      </div>
    );
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
      {testable ? (
        <button type="button" className={buttonClass("tinted", "sm")} disabled={busy !== null} onClick={() => void test()}>
          {busy === "test" ? <Spinner small /> : null}
          {busy === "test" ? "Testing…" : "Test"}
        </button>
      ) : null}
      <button type="button" className={buttonClass(mark?.verdict === "usable" ? "prominent" : "gray", "sm")} disabled={busy !== null} onClick={() => setAsking(asking === "usable" ? null : "usable")} aria-pressed={mark?.verdict === "usable"}>
        Usable
      </button>
      <button type="button" className={buttonClass(mark?.verdict === "unusable" ? "prominent" : "gray", "sm")} disabled={busy !== null} onClick={() => setAsking(asking === "unusable" ? null : "unusable")} aria-pressed={mark?.verdict === "unusable"}>
        Unusable
      </button>
      {result ? <Badge tone={LEVEL_TONE[result.level] ?? "info"}>{result.message}</Badge> : null}
      {pasteable ? (
        <button type="button" className={buttonClass("gray", "sm")} disabled={busy !== null} onClick={() => setPasting((x) => !x)} aria-expanded={pasting} title="Paste a new key for this provider">
          New key
        </button>
      ) : null}
      {saved ? <span className="w-full text-muted">{saved}</span> : savedAt ? <span className="text-muted">Key saved {savedAt}</span> : null}
      {pasting ? (
        <span className="flex w-full flex-wrap items-center gap-2">
          <input
            type="password"
            className={`${BOX} flex-[1_1_16rem] font-mono`}
            placeholder={`Paste the new ${name} key`}
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            autoFocus
            aria-label={`New ${name} key`}
          />
          <button type="button" className={buttonClass("prominent", "sm")} disabled={busy !== null || !/^[\x21-\x7e]{16,512}$/.test(newKey.trim())} onClick={() => void savePasted()}>
            Save key
          </button>
        </span>
      ) : null}
      {liveUsers.length && showUsers ? (
        <span className="line-clamp-2 w-full text-muted" title={`Used by: ${liveUsers.join("; ")}. Deleting stops them, so Delete is off for this key.`}>
          Used by: {liveUsers.join("; ")}. Deleting stops them, so Delete is off for this key.
        </span>
      ) : null}
      {file && !liveUsers.length ? (
        <button type="button" className={buttonClass("gray", "sm")} disabled={busy !== null} onClick={() => { setDeleting((d) => !d); setTyped(""); }} aria-expanded={deleting}>
          Delete
        </button>
      ) : null}
      {gone ? <span className="w-full text-muted">Deleted: moved to {gone} (move it back to restore it).</span> : null}
      {mark ? (
        <span className="w-full whitespace-pre-wrap text-muted [overflow-wrap:anywhere]" data-mark-note>
          Marked {mark.verdict === "rejected" ? "declined" : mark.verdict} {mark.decided_at.slice(5, 10)}
          {mark.note ? `: ${mark.note}` : ""}
        </span>
      ) : null}
      {deleting ? (
        <span role="alertdialog" aria-label={`Delete the ${name} key`} className="flex w-full flex-col gap-1.5 rounded-lg border border-bad/40 bg-bad/5 p-2.5">
          <span className="text-ink">
            Delete the <strong>{name}</strong> key? It moves to common-data/keys/deleted/ (you can move it back). To confirm, type <strong>{name}</strong>:
          </span>
          <span className="flex flex-wrap items-center gap-2">
            <input
              className={`${BOX} flex-1 font-mono`}
              style={{ flexBasis: confirmBasis(name) }}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={name}
              autoComplete="off"
              spellCheck={false}
              autoFocus
              aria-label={`Type ${name} to confirm`}
            />
            <button type="button" className={`${buttonClass("gray", "sm")} text-bad`} disabled={busy !== null || typed !== name} onClick={() => void del()}>
              {busy !== null ? <Spinner small /> : null}
              Delete key
            </button>
            <button type="button" className={buttonClass("gray", "sm")} onClick={() => setDeleting(false)}>
              Cancel
            </button>
          </span>
        </span>
      ) : null}
      {asking ? (
        <span className="flex w-full flex-wrap items-center gap-2">
          <textarea
            className="block min-h-16 w-full resize-y rounded-md border border-line bg-transparent px-2.5 py-1.5 text-base leading-snug text-ink sm:text-sm"
            rows={2}
            placeholder={`Why ${asking}?`}
            aria-label={`Why ${asking}?`}
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            autoFocus
          />
          {PUBLIC_LIST ? (
            <>
              <label className="flex items-center gap-1.5 text-ink">
                <input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} />
                {TICK_WORDS}
              </label>
              <span className="w-full text-muted" data-tick-line>{TICK_LINE}</span>
            </>
          ) : null}
          <button type="button" className={buttonClass("prominent", "sm")} disabled={busy !== null || !note.trim()} onClick={() => void save(asking)}>
            {busy === asking ? <Spinner small /> : null}
            Save as {asking}
          </button>
        </span>
      ) : null}
      {error ? <span className="w-full text-bad">{error}</span> : null}
    </div>
  );
}
