import { complete } from "./llm";
import { getSettings } from "./settings";
import { store, uid, now } from "./store";
import { STAGE_LABEL, STAGE_ORDER, type EventRow, type Lead, type Message, type Metrics, type ReportRow } from "./types";

export async function computeMetrics(windowHours = 24 * 365): Promise<Metrics> {
  const since = new Date(Date.now() - windowHours * 3600_000).toISOString();
  const leads = (await store().list<Lead>("leads")).filter((l) => l.created_at >= since);
  const ids = new Set(leads.map((l) => l.id));
  const events = (await store().list<EventRow>("events", { since: { col: "created_at", iso: since } })).filter((e) => !e.lead_id || ids.has(e.lead_id));
  const msgs = (await store().list<Message>("messages", { eq: { role: "user" } })).filter((m) => ids.has(m.lead_id) && m.kind !== "system_note");

  const reachedIdx = (l: Lead) => STAGE_ORDER.indexOf(l.reached);
  const funnel = STAGE_ORDER.map((stage, i) => ({ stage, count: leads.filter((l) => reachedIdx(l) >= i).length }));
  const applied = leads.filter((l) => l.stage === "applied").length;

  const count = (xs: string[]) => Object.entries(xs.reduce<Record<string, number>>((a, x) => ((a[x] = (a[x] ?? 0) + 1), a), {})).sort((a, b) => b[1] - a[1]);
  const lossReasons = count(leads.filter((l) => l.loss_reason && (l.stage === "lost" || l.stage === "opted_out")).map((l) => l.loss_reason!)).map(([reason, c]) => ({ reason, count: c }));
  const objections = count(msgs.flatMap((m) => m.objections ?? [])).map(([tag, c]) => ({ tag, count: c }));
  const chatted = new Set(msgs.map((m) => m.lead_id));
  const costTotal = leads.reduce((a, l) => a + Number(l.cost_usd || 0), 0);
  const ev = (t: string) => events.filter((e) => e.type === t).length;

  return {
    window_hours: windowHours,
    leads: leads.length,
    funnel,
    applied,
    conversion_pct: leads.length ? Math.round((applied / leads.length) * 1000) / 10 : 0,
    loss_reasons: lossReasons,
    objections,
    chats: chatted.size,
    cost_total_usd: Math.round(costTotal * 10000) / 10000,
    cost_per_chat_usd: chatted.size ? Math.round((costTotal / chatted.size) * 10000) / 10000 : 0,
    escalations: ev("escalated"),
    guardrail_blocks: ev("guardrail_number") + ev("discount_blocked"),
    fallbacks: ev("fallback_used"),
    followups_sent: ev("followup_sent"),
    opt_outs: ev("opt_out"),
  };
}

const LABEL: Record<string, string> = {
  rate_too_high: "Rate feels high", competitor: "Competitor offer", discount: "Asked for a discount", fees: "Fees",
  not_now: "Not now", undecided: "Undecided", documents: "Documents", trust: "Trust", credit_score: "Credit score",
  no_response: "No reply after 3 follow-ups", ineligible: "Not eligible", opted_out: "Opted out",
};
export const label = (k: string) => LABEL[k] ?? k.replace(/_/g, " ");

export function ruleRecommendation(m: Metrics) {
  const biggestDrop = m.funnel.slice(1).map((f, i) => ({ from: m.funnel[i], to: f, lost: m.funnel[i].count - f.count })).sort((a, b) => b.lost - a.lost)[0];
  const topObjection = m.objections[0];
  if (!m.leads) return "No leads yet. Run Simulate leads on the Evals page to fill the funnel.";
  if (topObjection && ["rate_too_high", "discount", "competitor"].includes(topObjection.tag))
    return `Most pushback is on price (${label(topObjection.tag).toLowerCase()}). Ask credit to approve a wider discount band for strong CIBIL profiles so the agent can close these without a hand-off.`;
  if (m.loss_reasons[0]?.reason === "no_response")
    return "Leads go quiet after the offer. Move the first follow-up earlier and lead with the saved quote.";
  if (biggestDrop?.lost) return `The biggest drop is ${STAGE_LABEL[biggestDrop.from.stage]} to ${STAGE_LABEL[biggestDrop.to.stage]}. Review those transcripts first.`;
  return "The funnel is healthy. Keep the current scripts and watch cost per chat.";
}

export async function recommendation(m: Metrics) {
  const s = await getSettings();
  if (!s.anthropic_key || s.failure_mode !== "none") return { text: ruleRecommendation(m), by: "rules" };
  try {
    const r = await complete(s.anthropic_key,
      "You advise the head of sales at a consumer lender. Given a day's metrics for an AI loan sales agent, write exactly one recommended action in one or two sentences. Be specific and use only figures present in the data.",
      JSON.stringify(m));
    return { text: r.text, by: "claude" };
  } catch {
    return { text: ruleRecommendation(m), by: "rules" };
  }
}

export function reportHtml(m: Metrics, rec: string) {
  const row = (a: string, b: string | number) => `<tr><td style="padding:6px 0;color:#55555c">${a}</td><td style="padding:6px 0;text-align:right;font-variant-numeric:tabular-nums">${b}</td></tr>`;
  return `<div style="font-family:Helvetica,Arial,sans-serif;max-width:560px;margin:auto;color:#0e0e10">
<h2 style="font-weight:500;letter-spacing:-.02em">LoanSaathi daily report</h2>
<p style="padding:12px 14px;background:#eef0ff;border:1px solid #c9cdff;border-radius:10px"><b style="font-weight:600">Recommended action.</b> ${rec}</p>
<h3 style="font-weight:500">Funnel</h3><table style="width:100%;border-collapse:collapse">${m.funnel.map((f) => row(STAGE_LABEL[f.stage], f.count)).join("")}</table>
<h3 style="font-weight:500">Loss reasons</h3><table style="width:100%">${m.loss_reasons.map((l) => row(label(l.reason), l.count)).join("") || row("None", "")}</table>
<h3 style="font-weight:500">Top objections</h3><table style="width:100%">${m.objections.slice(0, 5).map((o) => row(label(o.tag), o.count)).join("") || row("None", "")}</table>
<h3 style="font-weight:500">Cost</h3><table style="width:100%">${row("Chats", m.chats)}${row("Cost per chat", "$" + m.cost_per_chat_usd.toFixed(4))}${row("Conversion", m.conversion_pct + "%")}${row("Escalations", m.escalations)}${row("Guardrail blocks", m.guardrail_blocks)}</table>
<p style="color:#86868e;font-size:12px">Unofficial demo. All leads are synthetic.</p></div>`;
}

export async function buildAndSendReport(windowHours = 24) {
  const m = await computeMetrics(windowHours);
  const rec = await recommendation(m);
  const s = await getSettings();
  let status = "not_configured";
  if (s.resend_key && s.report_to) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${s.resend_key}`, "content-type": "application/json" },
      body: JSON.stringify({ from: s.report_from || "LoanSaathi <onboarding@resend.dev>", to: s.report_to.split(",").map((x) => x.trim()), subject: `LoanSaathi daily report: ${m.applied} applied from ${m.leads} leads`, html: reportHtml(m, rec.text) }),
    }).catch((e: Error) => ({ ok: false, status: 0, text: async () => e.message }));
    status = r.ok ? "sent" : `failed_${r.status}`;
  }
  const row: ReportRow = { id: uid(), created_at: now(), payload: m, recommendation: rec.text, emailed_to: s.report_to ?? null, email_status: status };
  await store().insert("reports", row);
  return row;
}
