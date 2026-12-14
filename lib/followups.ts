import { FOLLOWUP } from "./config";
import { inr } from "./finance";
import { addMessage, logEvent, patchLead } from "./leads";
import { getSettings } from "./settings";
import { store } from "./store";
import type { Callback, Lead } from "./types";

const OPEN = new Set(["new", "engaged", "qualified", "offer_made", "application_started"]);

function istHour(d = new Date()) {
  return new Date(d.getTime() + 330 * 60_000).getUTCHours();
}

// Every figure here is read back from the lead's last tool result, so follow-ups can never invent a number.
function message(lead: Lead, attempt: number, isCallback: boolean) {
  const first = lead.name.split(" ")[0];
  const q = lead.quote, o = lead.offer;
  if (isCallback) return q
    ? `Hi ${first}, checking in as promised. Your quote is still open: ${inr(q.amount)} over ${q.tenure_months} months, EMI ${inr(q.emi)}. Want me to start the application?`
    : `Hi ${first}, checking in as promised. Shall we look at what you're eligible for? It takes a minute.`;
  if (lead.stage === "application_started") return `Hi ${first}, your application is nearly done. Finishing KYC is the last step, and your link is still active.`;
  if (q && attempt === 0) return `Hi ${first}, your quote of ${inr(q.amount)} with an EMI of ${inr(q.emi)} is saved. Any questions before you apply?`;
  if (o && attempt === 0) return `Hi ${first}, you're eligible for up to ${inr(o.max_amount)}. Tell me the amount you need and I'll show the EMI.`;
  if (attempt === 1) return `Hi ${first}, just making sure my last message reached you. Happy to answer anything, or I can stop messaging if you'd prefer. Reply STOP anytime.`;
  if (attempt >= 2) return `Hi ${first}, I'll leave it here for now. If you need a personal loan later, reply to this chat and I'll pick up where we left off.`;
  return `Hi ${first}, still thinking about the loan? Share your monthly take-home and EMIs and I'll show you a real offer.`;
}

export async function runFollowups(opts: { force?: boolean } = {}) {
  const s = await getSettings();
  const delays = s.fast_time ? FOLLOWUP.fastDelaysMinutes : FOLLOWUP.delaysMinutes;
  const leads = await store().list<Lead>("leads");
  const nowMs = Date.now();
  const quiet = !s.fast_time && (istHour() >= FOLLOWUP.quietStartHourIST || istHour() < FOLLOWUP.quietEndHourIST);
  const out = { checked: 0, sent: 0, dropped: 0, skipped: [] as { lead: string; why: string }[] };

  for (const lead of leads) {
    if (!OPEN.has(lead.stage)) continue;
    out.checked++;
    const skip = (why: string) => out.skipped.push({ lead: lead.name, why });
    if (lead.opted_out) { skip("opted out"); continue; }
    if (lead.needs_human) { skip("with a loan officer"); continue; }
    if (!lead.next_followup_at) { skip("nothing scheduled"); continue; }
    const due = new Date(lead.next_followup_at).getTime() <= nowMs;
    if (!due && !opts.force) { skip("not due yet"); continue; }
    if (quiet && !opts.force) { skip("quiet hours (9pm to 9am IST)"); continue; }

    if (lead.followup_count >= FOLLOWUP.maxTries) {
      await patchLead(lead.id, { stage: "lost", loss_reason: "no_response", next_followup_at: null });
      await logEvent(lead.id, "dropped", { reason: "no_response", tries: lead.followup_count });
      out.dropped++;
      continue;
    }

    const callbacks = await store().list<Callback>("callbacks", { eq: { lead_id: lead.id, status: "scheduled" } });
    const cb = callbacks.find((c) => new Date(c.scheduled_for).getTime() <= nowMs || opts.force);
    if (cb) await store().update<Callback>("callbacks", cb.id, { status: "done" });

    const text = message(lead, lead.followup_count, !!cb);
    await addMessage({ lead_id: lead.id, role: "assistant", content: text, kind: "followup", model: "template" });
    const count = lead.followup_count + 1;
    const next = new Date(nowMs + (delays[Math.min(count, delays.length - 1)]) * 60_000).toISOString();
    await patchLead(lead.id, { followup_count: count, next_followup_at: next, last_agent_at: new Date().toISOString() });
    await logEvent(lead.id, "followup_sent", { attempt: count, callback: !!cb });
    out.sent++;
  }
  return out;
}
