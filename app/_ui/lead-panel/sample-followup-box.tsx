"use client";
// "Follow up with the sample's link": the three texts for a lead whose sample is live, when this person may pick one.
// The panel keys it by lead, so each lead starts fresh. Nothing renders unless the server offers it; a pick writes the text into the lead's next follow-up step. Nothing is sent.
import { useEffect, useState } from "react";
import { Badge } from "@/app/_ui/badge";
import { StatusNote } from "@/app/_ui/status-note";
import { btnOutline, panel } from "@/lib/ui-classes";

type Offer = { channel: "email" | "whatsapp"; step: number; texts: { key: string; text: string }[] };

export function SampleFollowUpBox({ leadId, onPicked }: { leadId: string; onPicked: () => void | Promise<void> }) {
  const [offer, setOffer] = useState<Offer | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/leads/${leadId}/sample-followup`)
      .then((r) => r.json())
      .then((j: { ok?: boolean } & Partial<Offer>) => {
        if (live && j.ok && j.texts && j.step && j.channel) setOffer({ channel: j.channel, step: j.step, texts: j.texts });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [leadId]);
  const pick = async (key: string) => {
    setBusy(true);
    setErr("");
    const r = (await fetch(`/api/leads/${leadId}/sample-followup`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pick: key }) })
      .then((x) => x.json())
      .catch(() => ({ ok: false, why: "No answer from the server." }))) as { ok: boolean; step?: number; why?: string };
    setBusy(false);
    if (!r.ok) return setErr(r.why ?? "Not saved.");
    setSaved(r.step ?? offer?.step ?? null);
    setOffer(null);
    await onPicked();
  };
  if (saved !== null) return <StatusNote tone="good" className="mt-2">{`Saved as follow-up ${saved}. Send it from your Follow up list.`}</StatusNote>;
  if (!offer) return null;
  return (
    <section data-sample-followup className={`${panel} mt-3 p-3 text-sm`}>
      <h3 className="font-medium">Follow up with the sample&apos;s link</h3>
      <p className="mt-1 text-muted">
        Pick one: it goes into follow-up {offer.step} as your text, due now in your Follow up list, on {offer.channel === "email" ? "email" : "WhatsApp"}. Nothing is sent.
      </p>
      <ul className="mt-2 space-y-2">
        {offer.texts.map((t) => (
          <li key={t.key} className="rounded-lg border border-line p-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">
                {t.key}
                {t.key === "A" ? <Badge tone="go" className="ml-2">Default</Badge> : null}
              </span>
              <button type="button" disabled={busy} onClick={() => void pick(t.key)} className={btnOutline}>
                Use this
              </button>
            </div>
            <p className="mt-1 whitespace-pre-wrap">{t.text}</p>
          </li>
        ))}
      </ul>
      {err ? <StatusNote tone="bad" className="mt-2">{err}</StatusNote> : null}
    </section>
  );
}
