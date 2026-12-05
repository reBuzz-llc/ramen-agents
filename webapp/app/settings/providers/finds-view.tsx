"use client";

import { LEVEL_TONE } from "@/lib/status";
import { useState } from "react";
import { sendJson } from "@/lib/client";
import { keyPage } from "@/lib/key-pages";
import type { TestResult } from "@/lib/keys";
import type { FindRow, Verdict } from "@/lib/provider-finds";
import type { HandKey } from "@/lib/find-keys";
import { isTextModel, MARKS_REACH, markTone, NO_API_ASK, NO_API_NOTE, noApiKnown, notAnswering, notesVsList, quickMark, TICK_LINE, TICK_WORDS, TOOL_KEY_LINE } from "@/lib/provider-models";
import { noteIsFree, REAL_TEST } from "@/lib/key-no-bill";
import { usePoll } from "../../hooks";
import { Badge, buttonClass, EmptyNote, Panel, Spinner } from "../../ui";
import UnusableBox from "./unusable-box";
import { AddByHand, HandKeysPanel, RemovedPanel } from "./find-extras";
import { PUBLIC_LIST } from "@/lib/ext-about";

const KIND_LABEL: Record<string, string> = { model: "model provider", tool: "tool", none: "no API found" };
const field = "w-full min-w-0 rounded-lg bg-fill-3 px-3 py-2 text-base sm:text-sm text-ink placeholder:text-muted focus:ring-2 focus:ring-sys-blue/40 focus:outline-none";
const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
};

type Data = { finds: FindRow[]; decided: Verdict[]; /**/ down?: string[]; /**/ handKeys?: HandKey[] | null };
const FIND_HINT = `Hides it from this list; no key or model chain changes. ${MARKS_REACH}`.trim();

/** The provider's own site: a source on the endpoint's domain, else that domain's home; never a list that mentioned it. */
function providerSite(f: FindRow): string {
  const dom = (u: string) => host(u).split(".").slice(-2).join(".");
  const own = f.endpoint ? dom(f.endpoint) : "";
  if (!own) return f.kind === "tool" ? (f.site ?? "") : "";
  return f.sources.find((s) => dom(s) === own) ?? `https://${own}/`;
}

function MarkForm({ name, slug, kind, url, free, note: note0, publicNote: pub0 = false, onDone }: { name: string; slug: string; kind: "model" | "tool"; url: string; free: string; note?: string; publicNote?: boolean; onDone: () => void }) {
  const [note, setNote] = useState(note0 ?? "");
  const [pub, setPub] = useState(pub0);
  const [k, setK] = useState(kind);
  const [busy, setBusy] = useState<"usable" | "unusable" | null>(null);
  const [error, setError] = useState("");
  const mark = async (verdict: "usable" | "unusable") => {
    setBusy(verdict);
    setError("");
    const sent = await sendJson<{ ok?: boolean; error?: string }>("/api/provider-finds", "POST", { action: "mark", name, slug, verdict, note, kind: k, url, free, publicNote: pub });
    setBusy(null);
    if (sent.ok && sent.body?.ok) onDone();
    else setError(sent.body?.error ?? sent.error ?? "could not save");
  };
  return (
    <div className="mt-3 space-y-2">
      <label className="block text-xs font-semibold text-muted">
        Your note
        <input className={`${field} mt-1`} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Free, no card: answered our test in a second" />
      </label>
      {PUBLIC_LIST ? (
        <>
          <label className="flex items-center gap-2 text-xs text-ink">
            <input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} />
            {TICK_WORDS}
          </label>
          <p className="text-xs text-muted" data-tick-line>{TICK_LINE}</p>
        </>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <select className="rounded-lg bg-fill-3 px-2 py-1.5 text-base text-ink sm:text-sm" value={k} onChange={(e) => setK(e.target.value as "model" | "tool")} aria-label="Kind">
          <option value="model">AI model</option>
          <option value="tool">Search, email or other tool</option>
        </select>
        <button type="button" className={buttonClass("prominent", "sm")} disabled={busy !== null || !note.trim()} onClick={() => void mark("usable")}>
          {busy === "usable" ? <Spinner small /> : null}
          Usable
        </button>
        <button type="button" className={buttonClass("gray", "sm")} disabled={busy !== null || !note.trim()} onClick={() => void mark("unusable")}>
          {busy === "unusable" ? <Spinner small /> : null}
          Unusable
        </button>
      </div>
      {error ? <p className="text-xs text-bad">{error}</p> : null}
    </div>
  );
}

/** `plain`: a card outside New finds (a key is on file): no tick box and no Unusable. `onChanged`: reload the list. */
function FindCard({ f, picked = false, onPick, onMarked, plain = false, onChanged }: { f: FindRow; picked?: boolean; onPick?: (on: boolean) => void; onMarked?: () => void; plain?: boolean; onChanged: () => void }) {
  const [asking, setAsking] = useState(false);
  // a test's address and model are kept only when that test answered; an older, failed one does not overrule the find
  const lastGood = f.test?.ok ? f.test : null;
  const [endpoint, setEndpoint] = useState(lastGood?.endpoint ?? f.correction?.endpoint ?? f.endpoint);
  // the Scout's model note is sometimes words ("OpenAI-compatible API"), not an id: then the field starts empty and the test
  // asks the provider's own model list
  const [model, setModel] = useState((lastGood?.model && !/\s/.test(lastGood.model) ? lastGood.model : null) ?? f.models.find((m) => !/\s/.test(m) && isTextModel(m)) ?? "");
  const [key, setKey] = useState("");
  const [listed, setListed] = useState<string[] | null>(null);
  const [typing, setTyping] = useState(false);
  const [loading, setLoading] = useState(false);
  const [listNote, setListNote] = useState("");
  const loadModels = async () => {
    setLoading(true);
    setListNote("");
    const sent = await sendJson<{ base?: string; ids?: string[]; error?: string }>("/api/provider-finds", "POST", { action: "models", slug: f.slug, keyName: f.onFile?.slug, endpoint, key: f.onFile ? undefined : key.trim() || undefined });
    setLoading(false);
    if (sent.body?.ids?.length) {
      setListed(sent.body.ids);
      setTyping(false);
      if (sent.body.base && sent.body.base !== endpoint) setEndpoint(sent.body.base);
      if (model && !sent.body.ids.includes(model)) setModel("");
      setListNote(`${sent.body.ids.length} model${sent.body.ids.length === 1 ? "" : "s"} listed by the provider.`);
    } else {
      setListed(null);
      setTyping(true);
      setListNote(sent.body?.error ?? sent.error ?? "the model list did not load");
    }
  };
  const [busy, setBusy] = useState<"test" | "real" | "save" | "address" | null>(null);
  // the last test, said as such with its time, until a new one runs
  const [result, setResult] = useState<TestResult | null>(f.test ? { ok: f.test.ok, level: f.test.level as TestResult["level"], message: `Last test ${f.test.at.slice(5, 16).replace("T", " ")}: ${f.test.message.replace(/<head>[\s\S]*?<\/head>/i, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()}` } : null);
  const [saved, setSaved] = useState(f.onFile ? `Tests use common-data/keys/${f.onFile.file}.` : "");
  const [error, setError] = useState("");
  const get = keyPage(f.slug)?.url ?? providerSite(f);
  const testable = !f.kind || f.kind === "model" || (f.kind === "none" && !!f.correction);
  const realOk = testable && noteIsFree(f.free);
  const clash = listed ? notesVsList(f.models, listed) : null;
  const run = async (what: "test" | "real" | "save") => {
    setBusy(what);
    setError("");
    if (what === "test" || what === "real") {
      const sent = await sendJson<TestResult & { error?: string }>("/api/provider-finds", "POST", { action: what === "real" ? "real-test" : "test", slug: f.slug, keyName: f.onFile?.slug, endpoint, model, key: f.onFile ? undefined : key.trim() || undefined });
      if (sent.body?.level) setResult(sent.body);
      else setError(sent.body?.error ?? sent.error ?? "the test did not run");
    } else {
      const sent = await sendJson<{ ok?: boolean; file?: string; ending?: string; answered?: boolean; error?: string }>("/api/provider-finds", "POST", { action: "save", slug: f.slug, key: key.trim() });
      if (sent.ok && sent.body?.ok) {
        const as = `Saved the key ending in ${sent.body.ending} as ${sent.body.file}`;
        setSaved(
          f.kind === "tool"
            ? `${as}. ${TOOL_KEY_LINE}`
            : !testable
              ? `${as}. ${NO_API_ASK} above to test it.`
              : sent.body.answered
                ? `${as}. A provider the bots already know starts being used at their next restart.`
                : `${as}; this key has not answered a test yet.`,
        );
        setKey("");
      } else setError(sent.body?.error ?? sent.error ?? "could not save");
    }
    setBusy(null);
  };
  const address = async (action: "set-endpoint" | "clear-endpoint" | "remove-by-hand") => {
    setBusy("address");
    setError("");
    const sent = await sendJson<{ ok?: boolean; error?: string }>("/api/provider-finds", "POST", { action, slug: f.slug, endpoint });
    setBusy(null);
    if (sent.ok && sent.body?.ok) onChanged();
    else setError(sent.body?.error ?? sent.error ?? "could not save");
  };
  const keyField = f.onFile ? (
    <p className="text-xs text-muted sm:col-span-2">API key: the one on file, common-data/keys/{f.onFile.file}.</p>
  ) : (
    <label className="block text-xs text-muted sm:col-span-2">
      API key
      <input className={`${field} mt-1 font-mono`} type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste the key" />
    </label>
  );
  const saveButton = f.onFile ? null : (
    <button type="button" className={buttonClass("gray", "sm")} disabled={busy !== null || !key.trim()} onClick={() => void run("save")}>
      {busy === "save" ? <Spinner small /> : null}
      Save key
    </button>
  );
  return (
    <li className="py-4" data-find={f.slug}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="flex flex-wrap items-center gap-2 text-base font-semibold text-ink">
          {plain ? null : <input type="checkbox" checked={picked} onChange={(e) => onPick?.(e.target.checked)} aria-label={`Select ${f.name}`} />}
          {f.name}
          {f.kind ? <span className="rounded-full bg-fill-3 px-2 py-0.5 text-xs font-medium text-muted" data-kind={f.kind}>{KIND_LABEL[f.kind]}</span> : null}
        </h3>
        <span className="flex items-center gap-2 text-xs text-muted">
          {f.byHand ? `added by hand ${f.found}` : f.found ? `found ${f.found}` : "found by the Scout"}
          {f.byHand ? (
            <button type="button" className="text-xs text-accent underline" disabled={busy !== null} onClick={() => void address("remove-by-hand")} title="Takes it off this list. Its key file, if any, stays in common-data/keys.">
              Remove from the list
            </button>
          ) : null}
          {plain ? null : (
            <button type="button" className={buttonClass("gray", "sm")} onClick={() => setAsking((a) => !a)} aria-expanded={asking}>
              Unusable
            </button>
          )}
        </span>
      </div>
      {asking && !plain ? <UnusableBox count={1} body={{ action: "mark-unusable", slugs: [f.slug] }} hint={FIND_HINT} onDone={() => onMarked?.()} onCancel={() => setAsking(false)} /> : null}
      {f.free ? <p className="mt-1 text-sm break-words text-ink">{f.free}</p> : null}
      {f.kind === "none" ? (
        <>
          <p className="mt-1 text-xs font-semibold text-warn" data-no-api>
            {NO_API_NOTE} {f.correction ? "" : `${NO_API_ASK} under Add a key.`}
          </p>
          {f.correction ? (
            <p className="mt-1 text-xs break-words text-ink" data-correction>
              Corrected on the dashboard {f.correction.at.slice(0, 16).replace("T", " ")} UTC: its API address is <span className="font-mono">{f.correction.endpoint}</span>.{" "}
              <button type="button" className="text-accent underline" disabled={busy !== null} onClick={() => void address("clear-endpoint")}>
                Remove the address
              </button>
            </p>
          ) : null}
        </>
      ) : !f.kind && noApiKnown(f) ? (
        <p className="mt-1 text-xs font-semibold text-warn" data-no-api>
          No API address known: put the API address from the provider&apos;s docs in Endpoint before testing.
        </p>
      ) : null}
      {f.why ? <p className="mt-1 line-clamp-3 text-xs break-words text-muted">{f.why}</p> : null}
      {f.onFile ? (
        <p className="mt-1 text-xs text-ink">One account per provider: free tiers count per account, and a second account breaks most terms.</p>
      ) : null}
      <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {f.onFile ? (
          <span className="rounded-full bg-sys-green/15 px-2 py-0.5 font-semibold text-good">Already on file: {f.onFile.file}</span>
        ) : get && f.kind !== "none" ? (
          <a href={get} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent underline">
            Get a key at {host(get)} ↗
          </a>
        ) : null}
        {f.sources.filter((s) => s !== get).slice(0, 3).map((s) => (
          <a key={s} href={s} target="_blank" rel="noopener noreferrer" className="text-muted underline">
            {host(s)}
          </a>
        ))}
      </p>
      {testable ? (
      <details className="mt-2" data-add-key="model">
        <summary className="cursor-pointer text-xs font-semibold text-muted">Add a key</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <label className="block text-xs text-muted">
            Endpoint
            <input className={`${field} mt-1 font-mono`} value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder="https://api.example.com/v1" />
          </label>
          <div className="block text-xs text-muted">
            <label htmlFor={`model-${f.slug}`}>Model to ask</label>
            <div className="mt-1 flex flex-col gap-2 sm:flex-row">
              {listed && !typing ? (
                <select
                  id={`model-${f.slug}`}
                  className={`${field} font-mono`}
                  value={model}
                  onChange={(e) => (e.target.value === "__type" ? (setTyping(true), setModel("")) : setModel(e.target.value))}
                >
                  <option value="">Pick automatically (the first listed)</option>
                  {listed.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                  <option value="__type">Type a model id…</option>
                </select>
              ) : (
                <input
                  id={`model-${f.slug}`}
                  className={`${field} font-mono`}
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  list={`models-${f.slug}`}
                  placeholder={listed ? "a model id" : "empty: picked from the provider's list, when it has one"}
                />
              )}
              <button type="button" className={buttonClass("gray", "sm")} disabled={loading || (!key.trim() && !f.hasKey)} onClick={() => void loadModels()} title="Ask the provider for its models with this key">
                {loading ? <Spinner small /> : null}
                Load models
              </button>
            </div>
            <datalist id={`models-${f.slug}`}>
              {f.models.filter((m) => !/\s/.test(m) && isTextModel(m)).map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            {listNote ? <p className="mt-1 text-xs text-muted">{listNote}</p> : null}
            {clash ? (
              <p className="mt-1 text-xs break-words text-muted" data-model-clash>
                Its notes name {clash.notes}; its model list gives {clash.list}. Check which models you will get before saving a key.
              </p>
            ) : null}
          </div>
          {keyField}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" className={buttonClass("tinted", "sm")} disabled={busy !== null || (!key.trim() && !f.hasKey)} onClick={() => void run("test")}>
            {busy === "test" ? <Spinner small /> : null}
            {busy === "test" ? "Testing…" : "Test"}
          </button>
          {saveButton}
          <span className="text-xs text-muted">Test reads the model list (the address as given, else with /v1) and calls no model; the result names the address and model used.</span>
        </div>
        {realOk ? (
          <div className="mt-2 flex flex-wrap items-center gap-2" data-real-test>
            <button type="button" className={buttonClass("gray", "sm")} disabled={busy !== null || (!key.trim() && !f.hasKey)} onClick={() => void run("real")}>
              {busy === "real" ? <Spinner small /> : null}
              {busy === "real" ? "Calling…" : REAL_TEST}
            </button>
            <span className="text-xs text-muted">One chat call of at most 1 output token to the model above: it uses a few tokens of the free allowance. Only when you press it.</span>
          </div>
        ) : null}
        {result ? (
          <p role="status" className="mt-2">
            <Badge tone={LEVEL_TONE[result.level] ?? "info"}>{result.message}</Badge>
          </p>
        ) : null}
        {saved ? <p className="mt-2 text-xs text-ink">{saved}</p> : null}
        {error ? <p className="mt-2 text-xs text-bad">{error}</p> : null}
      </details>
      ) : (
        <details className="mt-2" data-add-key={f.kind === "tool" ? "tool" : "none"}>
          <summary className="cursor-pointer text-xs font-semibold text-muted">Add a key</summary>
          {f.kind === "tool" ? <p className="mt-2 text-xs text-ink">{TOOL_KEY_LINE} There is no model to test.</p> : null}
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {f.kind === "none" ? (
              <div className="block text-xs text-muted sm:col-span-2">
                <label htmlFor={`address-${f.slug}`}>Endpoint: {NO_API_ASK.charAt(0).toLowerCase() + NO_API_ASK.slice(1)}</label>
                <div className="mt-1 flex flex-col gap-2 sm:flex-row">
                  <input id={`address-${f.slug}`} className={`${field} font-mono`} value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder="https://api.example.com/v1" />
                  <button type="button" className={buttonClass("gray", "sm")} disabled={busy !== null || !endpoint.trim()} onClick={() => void address("set-endpoint")}>
                    {busy === "address" ? <Spinner small /> : null}
                    Use this address
                  </button>
                </div>
                <p className="mt-1">With an address the card offers Load models and Test, like a model provider&apos;s. The Scout&apos;s note stays.</p>
              </div>
            ) : null}
            {keyField}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">{saveButton}</div>
          {saved ? <p className="mt-2 text-xs text-ink">{saved}</p> : null}
          {error ? <p className="mt-2 text-xs text-bad">{error}</p> : null}
        </details>
      )}
    </li>
  );
}

function DecidedRow({ v, onDone, down = [] }: { v: Verdict; onDone: () => void; down?: string[] }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const fromTab = quickMark(v); //set on the Find tab, so it has Undo and nothing that could publish it
  const bringBack = async () => {
    setError("");
    const sent = await sendJson<{ ok?: boolean; error?: string }>("/api/provider-finds", "POST", { action: fromTab ? "undo-unusable" : "unmark", name: v.name, slug: v.slug });
    if (sent.ok && sent.body?.ok) onDone();
    else setError(sent.body?.error ?? sent.error ?? "could not undo");
  };
  return (
    <li className="py-2.5 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="font-semibold text-ink">{v.name}</span>
        <Badge tone={markTone(v.verdict, fromTab)}>{fromTab ? "unusable" : v.verdict === "usable" ? (v.status ?? "usable") : v.verdict}</Badge>
        {notAnswering(v, down) ? (
          <span data-not-answering>
            <Badge tone="warn">not answering</Badge>
          </span>
        ) : null}
        <span className="text-xs text-muted">
          {fromTab ? `${v.decided_at.slice(0, 16).replace("T", " ")} UTC` : v.decided_at.slice(0, 10)} · {v.by}
        </span>
        {fromTab ? null : (
          <button type="button" className="text-xs text-accent underline" onClick={() => setEditing((e) => !e)} aria-expanded={editing}>
            {editing ? "Close" : "Change"}
          </button>
        )}
        {v.verdict === "rejected" ? (
          <button type="button" className="text-xs text-accent underline" onClick={() => void bringBack()}>
            {fromTab ? "Undo" : "Bring back"}
          </button>
        ) : null}
      </div>
      {v.note ? <p className="mt-0.5 text-xs break-words text-muted">{v.note}</p> : null}
      {v.private_note ? (
        <p className="mt-0.5 text-xs break-words text-muted">
          <span className="font-medium">our note:</span> {v.private_note}
        </p>
      ) : null}
      {error ? <p className="mt-0.5 text-xs text-bad">{error}</p> : null}
      {editing ? (
        <MarkForm name={v.name} slug={v.slug} kind={v.kind} url={v.url} free={v.free} note={v.note} publicNote={!!v.public_note && v.listed !== false} onDone={() => { setEditing(false); onDone(); }} />
      ) : null}
    </li>
  );
}

export default function FindsView() {
  const { data, error, reload } = usePoll<Data>("provider-finds", 5 * 60_000);
  const load = reload;
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  if (!data) return error ? <p className="text-sm text-bad">{error}</p> : <Spinner />;
  const removed = data.finds.filter((f) => !f.onFile && !f.declined && f.removed);
  const fresh = data.finds.filter((f) => !f.onFile && !f.declined && !f.removed);
  const inUse = data.finds.filter((f) => f.onFile && !f.declined);
  const needsCard = (f: FindRow) => f.kind === "none" || !!f.byHand;
  // a hand-saved key can take the name of any find that has no key file of its own name yet (a find matched loosely to this
  // very key, by the start of its name, is the likeliest). No key file is named in this comment: lib/key-users.ts reads
  // the dashboard's code, and a file name written here would count as a user of that key.
  const attachable = data.finds.filter((f) => !f.declined && f.onFile?.slug !== f.slug).map((f) => ({ slug: f.slug, name: f.name }));
  const listed = data.finds.filter((f) => f.declined);
  const usable = data.decided.filter((v) => v.verdict === "usable");
  const off = data.decided.filter((v) => v.verdict !== "usable");
  const picks = fresh.filter((f) => ticked.has(f.slug));
  const pick = (slug: string, on: boolean) => setTicked((t) => {
    const next = new Set(t);
    if (on) next.add(slug);
    else next.delete(slug);
    return next;
  });
  const marked = () => {
    setTicked(new Set());
    void load();
  };
  return (
    <div className="space-y-5">
      <AddByHand onDone={() => void load()} />
      <Panel title={`New finds (${fresh.length})`} hint="Free APIs the Scout found that we do not use yet. Get a key on the provider's site, add it on the card (Add a key), test it when it is a model provider, and save it: a saved key moves the find to Already in use.">
        {fresh.length ? (
          <>
            <label className="flex items-center gap-2 text-xs font-semibold text-muted">
              <input type="checkbox" checked={picks.length === fresh.length} onChange={(e) => setTicked(new Set(e.target.checked ? fresh.map((f) => f.slug) : []))} />
              {picks.length ? `${picks.length} selected` : "Select all"}
            </label>
            {picks.length ? <UnusableBox count={picks.length} body={{ action: "mark-unusable", slugs: picks.map((f) => f.slug) }} hint={FIND_HINT} onDone={marked} onCancel={() => setTicked(new Set())} /> : null}
            <ul className="divide-y divide-line">
              {fresh.map((f) => (
                <FindCard key={`${f.slug}-${f.correction?.at ?? ""}`} f={f} picked={ticked.has(f.slug)} onPick={(on) => pick(f.slug, on)} onMarked={marked} onChanged={() => void load()} />
              ))}
            </ul>
          </>
        ) : (
          <EmptyNote>Nothing new. The Scout&apos;s next find shows here.</EmptyNote>
        )}
      </Panel>
      <RemovedPanel rows={removed} onDone={() => void load()} />
      <HandKeysPanel keys={data.handKeys} finds={attachable} onDone={() => void load()} />
      {inUse.length ? (
        <Panel title={`Already in use (${inUse.length})`} hint="Finds that already have a key on file: left out of New finds. One that still needs its API address, or that you added by hand, keeps its card here.">
          <ul className="flex flex-wrap gap-2 text-sm">
            {inUse.filter((f) => !needsCard(f)).map((f) => (
              <li key={f.slug} className="rounded-full bg-fill-3 px-3 py-1 text-ink">
                {f.name} <span className="text-xs text-muted">{f.onFile?.file ? `· ${f.onFile.file}` : "· keyless"}</span>
              </li>
            ))}
          </ul>
          {inUse.some(needsCard) ? (
            <ul className="mt-2 divide-y divide-line border-t border-line">
              {inUse.filter(needsCard).map((f) => (
                <FindCard key={`${f.slug}-${f.correction?.at ?? ""}`} f={f} plain onChanged={() => void load()} />
              ))}
            </ul>
          ) : null}
        </Panel>
      ) : null}
      <Panel title={`Marked unusable (${off.length + listed.length})`} hint={`Left out of New finds. ${MARKS_REACH} Rows from the Scout's list are read from it and change only there.`}>
        <details data-marked-unusable>
          <summary className="cursor-pointer text-xs font-semibold text-muted">Show the list</summary>
          <ul className="mt-1 divide-y divide-line">
            {off.map((v) => (
              <DecidedRow key={`${v.slug}-${v.name}`} v={v} onDone={() => void load()} down={data.down ?? []} />
            ))}
            {listed.map((f) => (
              <li key={f.slug} className="py-2.5 text-sm">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="font-semibold text-ink">{f.name}</span>
                  <Badge tone={markTone("unusable", false)}>unusable</Badge>
                  <span className="text-xs text-muted">{f.declined?.at ? `${f.declined.at} · ` : ""}from the Scout&apos;s list</span>
                </div>
                {f.declined?.reason ? <p className="mt-0.5 text-xs break-words text-muted">{f.declined.reason}</p> : null}
              </li>
            ))}
          </ul>
        </details>
      </Panel>
      <Panel title="Your marks" aside={`${usable.length} usable`} hint={`Usable marks. ${MARKS_REACH} Change one to move it to Marked unusable or reword its note.`}>
        <ul className="divide-y divide-line">
          {usable.map((v) => (
            <DecidedRow key={`${v.slug}-${v.name}`} v={v} onDone={() => void load()} down={data.down ?? []} />
          ))}
        </ul>
      </Panel>
    </div>
  );
}
