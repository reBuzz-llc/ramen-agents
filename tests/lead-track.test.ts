import { describe, expect, it } from "vitest";
import { leadTracks, type Track, type TrackExtra } from "@/lib/lead-track";
import { emailSteps, whatsappSteps } from "@/lib/lead-workflow";

const NOW = new Date("2026-11-23T10:00:00Z");
const line = (t: Track) => t.nodes.map((n) => `${n.label}:${n.state}`);
const email = (l: Record<string, unknown>, x: TrackExtra = {}) => leadTracks(l, NOW, x)[0];
const wa = (l: Record<string, unknown>, x: TrackExtra = {}) => leadTracks(l, NOW, x)[1];
const SENT = { email_status: "Email Sent", result: "Emailed" };
const WA_SENT = { whatsapp: "x", whatsapp_status: "WhatsApp msg sent" };

describe("the email line", () => {
  it("is Ready, Sent, Follow up, Replied, Meeting, Paid; a new lead's Ready can be pressed on the line", () => {
    const t = email({});
    expect(line(t)).toEqual(["Ready:next", "Sent:later", "Follow up:later", "Replied:later", "Meeting:later", "Paid:later"]);
    expect(t.nodes[0].step).toMatchObject({ label: "Ready to send" });
    expect(t.more).toEqual([]);
  });

  it("ready: Ready is current on the line, Sent is next", () => {
    const t = email({ email_status: "Ready to Send Email" });
    expect(line(t).slice(0, 3)).toEqual(["Ready:current", "Sent:next", "Follow up:later"]);
    expect(t.note).toBeNull();
  });

  it("sent: Follow up, Replied, Meeting or Paid, with Lost and Bounced in the menu", () => {
    const t = email(SENT);
    expect(line(t)).toEqual(["Ready:done", "Sent:current", "Follow up:next", "Replied:next", "Meeting:next", "Paid:next"]);
    expect(t.more.map((s) => s.label)).toEqual(["Lost", "Bounced"]);
    expect(t.note).toBeNull();
    expect(t.nodes[2].step).toMatchObject({ label: "Follow-up sent", followUp: "email", fields: {} });
  });

  it("a follow-up logged on email: Sent done, Follow up current, the answers can be pressed", () => {
    expect(line(email(SENT, { followUps: { email: 2 } }))).toEqual(["Ready:done", "Sent:done", "Follow up 2 of 3:current", "Replied:next", "Meeting:next", "Paid:next"]);
    // a follow-up on the other channel is not this line's, and after three there is none to press
    expect(line(email(SENT, { followUps: { whatsapp: 1 } }))[2]).toBe("Follow up:next");
    expect(line(email(SENT, { followUps: { whatsapp: 3 } }))[2]).toBe("Follow up:later");
  });

  it("an answer with no follow-up shows it as skipped, never done, and it cannot be pressed", () => {
    for (const [result, rest] of [["Replied", ["Replied:current", "Meeting:next", "Paid:next"]], ["Meeting", ["Replied:done", "Meeting:current", "Paid:next"]], ["Client", ["Replied:done", "Meeting:done", "Paid:current"]]] as const) {
      const t = email({ ...SENT, result });
      expect(line(t)).toEqual(["Ready:done", "Sent:done", "Follow up:skipped", ...rest]);
      expect(t.nodes[2].step).toBeUndefined();
    }
    expect(line(email({ ...SENT, result: "Replied" }, { followUps: { email: 1 } }))[2]).toBe("Follow up 1 of 3:done");
  });

  it.each([["Not interested", "Lost"], ["Bounced", "Bounced"]])("%s ends the line", (result, label) => {
    const t = email({ email_status: "Email Sent", result });
    expect(line(t)).toEqual(["Ready:done", "Sent:current", "Follow up:skipped", `${label}:stopped`]);
    expect(t.more).toEqual([]);
    expect(t.clears.map((c) => c.field)).toEqual(["result", "email_status"]);
  });

  it("a reply with no email sent does not claim an email", () => expect(line(email({ result: "Replied" })).slice(0, 4)).toEqual(["Ready:next", "Sent:later", "Follow up:skipped", "Replied:current"]));

  it("shows a value it cannot place", () => {
    expect(email({ email_status: "Something old" }).note).toBe("Something old");
    expect(email({ result: "Emailed" }).note).toBe("Emailed");
    expect(email({ result: "Not contacted" }).note).toBeNull();
  });

  it("offers clearing only what is set", () => {
    expect(email({}).clears).toEqual([]);
    expect(email({ email_status: "Ready to Send Email" }).clears.map((c) => c.label)).toEqual(["Clear email status"]);
  });
});

describe("the WhatsApp line", () => {
  it("is there only with a number or a status", () => {
    expect(leadTracks({}, NOW)).toHaveLength(1);
    expect(leadTracks({ whatsapp: "+1 555" }, NOW)).toHaveLength(2);
    expect(leadTracks({ whatsapp_status: "WhatsApp Verified" }, NOW)).toHaveLength(2);
  });

  it("is Verified, Sent, Follow up, Replied, Meeting, Paid; Asked and False number are in the menu", () => {
    const fresh = wa({ whatsapp: "x" });
    expect(line(fresh)).toEqual(["Verified:next", "Sent:later", "Follow up:later", "Replied:later", "Meeting:later", "Paid:later"]);
    expect(fresh.more.map((s) => s.label)).toEqual(["Asked to verify"]);
    const asked = wa({ whatsapp: "x", whatsapp_status: "Waiting response for WhatsApp verification" });
    expect(line(asked)[0]).toBe("Verified:next");
    expect(asked.note).toBe("Asked to verify");
    expect(asked.more.map((s) => s.label)).toEqual(["False number"]);
    expect(line(wa({ whatsapp: "x", whatsapp_status: "WhatsApp Verified" })).slice(0, 3)).toEqual(["Verified:current", "Sent:next", "Follow up:later"]);
    expect(line(wa(WA_SENT))).toEqual(["Verified:done", "Sent:current", "Follow up:next", "Replied:next", "Meeting:next", "Paid:next"]);
  });

  it("an answer on WhatsApp alone shows here, and the email line shows none", () => {
    const l = { ...WA_SENT, result: "Replied" };
    expect(line(wa(l, { followUps: { whatsapp: 1 } }))).toEqual(["Verified:done", "Sent:done", "Follow up 1 of 3:done", "Replied:current", "Meeting:next", "Paid:next"]);
    expect(line(email(l))).toEqual(["Ready:next", "Sent:later", "Follow up:later", "Replied:later", "Meeting:later", "Paid:later"]);
    expect([wa(l).clears.map((c) => c.field), email(l).clears.map((c) => c.field)]).toEqual([["result", "whatsapp_status"], []]);
  });

  it("a false number ends the line", () => expect(line(wa({ whatsapp: "x", whatsapp_status: "False Whatsapp Number" }))).toEqual(["False number:stopped"]));
});

describe("a lead sent on both channels", () => {
  const both = { ...SENT, ...WA_SENT };
  it("shows its one answer on the channel it is recorded for, else on email, never on both", () => {
    for (const [on, e, w] of [["whatsapp", false, true], ["email", true, false], [null, true, false]] as const) {
      const l = { ...both, result: "Meeting" };
      expect(line(email(l, { answeredOn: on })).includes("Meeting:current")).toBe(e);
      expect(line(wa(l, { answeredOn: on })).includes("Meeting:current")).toBe(w);
    }
  });
  it("its next answers are pressed on the line that shows it, each once", () => {
    const l = { ...both, result: "Replied" };
    const keys = (t: Track) => [...t.nodes.flatMap((n) => (n.step ? [n.step.key] : [])), ...t.more.map((s) => s.key)];
    expect(keys(wa(l, { answeredOn: "whatsapp" }))).toEqual(["result:Meeting", "result:Client", "result:Not interested"]);
    expect(keys(email(l, { answeredOn: "whatsapp" }))).toEqual([]);
    expect(keys(email(l))).toEqual(["result:Meeting", "result:Client", "result:Not interested"]);
  });
  it("a Lost recorded on WhatsApp ends that line only", () => {
    const l = { ...both, result: "Not interested" };
    expect(line(wa(l, { answeredOn: "whatsapp" })).at(-1)).toBe("Lost:stopped");
    expect(line(email(l, { answeredOn: "whatsapp" })).some((x) => x.endsWith("stopped"))).toBe(false);
  });
});

describe("no step is lost or changed", () => {
  const cases: Record<string, unknown>[] = [{}, { email_status: "Ready to Send Email" }, ...["Emailed", "Replied", "Meeting", "Client", "Not interested", "Bounced"].map((result) => ({ email_status: "Email Sent", result })), ...[null, "Waiting response for WhatsApp verification", "WhatsApp Verified", "WhatsApp msg sent", "False Whatsapp Number"].map((whatsapp_status) => ({ whatsapp: "x", whatsapp_status })), ...["Emailed", "Replied", "Meeting"].map((result) => ({ ...WA_SENT, email_status: "Email Sent", result }))];
  for (const answeredOn of [null, "whatsapp"] as const)
    it.each(cases.map((c) => [JSON.stringify(c), c] as const))(`%s (answered on ${answeredOn ?? "nothing recorded"}): every workflow step is on a line or in a menu, with the same writes`, (_n, l) => {
      const offered = [...emailSteps(l, NOW), ...whatsappSteps(l, NOW)];
      // the follow-up press is the Follow up tab's own, beside the workflow's steps
      const shown = leadTracks(l, NOW, { answeredOn }).flatMap((t) => [...t.nodes.flatMap((n) => (n.step ? [n.step] : [])), ...t.more]).filter((s) => !s.followUp);
      expect(shown.map((s) => s.key).sort()).toEqual(offered.map((s) => s.key).sort());
      for (const s of shown) expect(s.fields).toEqual(offered.find((o) => o.key === s.key)!.fields);
    });
  it("Paid stores Client, as Won did", () => expect(emailSteps(SENT, NOW).find((s) => s.label === "Paid")!.fields).toMatchObject({ result: "Client" }));
});
