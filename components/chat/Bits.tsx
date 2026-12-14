"use client";
import Link from "next/link";
import { Icon } from "../Icon";
import { ago, inr } from "../ui";
import type { EventRow, Message } from "@/lib/types";

const pct = (n: unknown) => `${n}%`;
type R = Record<string, unknown>;

function Linkified({ text }: { text: string }) {
  const parts = text.split(/(\/apply\/[a-z0-9]+)/i);
  return <>{parts.map((p, i) => (p.startsWith("/apply/") ? <Link key={i} href={p} target="_blank">Open application</Link> : <span key={i}>{p}</span>))}</>;
}

export function Bubble({ m }: { m: Message }) {
  const mine = m.role === "user";
  return (
    <>
      {m.kind === "followup" && <div className="followup-tag"><Icon name="alarm" className="i" />Automatic follow-up</div>}
      <div className={`msg ${mine ? "user" : "agent"}`}>
        <Linkified text={m.content} />
        <div className="meta">
          <span>{ago(m.created_at)}</span>
          {!mine && m.model && m.model !== "template" && m.model !== "rule" && <span>· {m.model}</span>}
        </div>
      </div>
    </>
  );
}

export function ToolCard({ m }: { m: Message }) {
  const r = (m.tool_result ?? {}) as R;
  const head = (icon: Parameters<typeof Icon>[0]["name"], label: string) => <div className="th"><Icon name={icon} />{label}</div>;
  switch (m.tool_name) {
    case "check_eligibility":
      if (r.status === "needs_confirmation") return <div className="toolcard warn">{head("alert", "Figures changed, confirming")}<div className="kv"><span>Earlier income</span><b>{inr(r.previous_monthly_income as number)}</b><span>Now</span><b>{inr(r.new_monthly_income as number)}</b></div></div>;
      if (r.eligible === false) return <div className="toolcard warn">{head("info", "Eligibility")}<div>Not eligible today{r.minimum_monthly_income ? `: minimum income is ${inr(r.minimum_monthly_income as number)}` : ""}.</div></div>;
      if (!r.eligible) return null;
      return (
        <div className="toolcard ok">
          {head("shield", "Eligibility checked")}
          <div><span className="faint small">You can borrow up to</span><div className="big">{inr(r.max_amount as number)}</div></div>
          <div className="kv"><span>Rate</span><b>{pct(r.offered_rate_pct)} a year</b><span>Tenure</span><b>{String(r.min_tenure_months)} to {String(r.max_tenure_months)} months</b><span>Processing fee</span><b>{pct(r.processing_fee_pct)}</b></div>
        </div>
      );
    case "calc_emi":
      if (r.status === "discount_not_allowed") return <div className="toolcard warn">{head("hand", "Discount above the cap")}<div>Sent to a loan officer for review. Lowest rate allowed now: <b>{pct(r.lowest_rate_you_may_offer_pct)}</b>.</div></div>;
      if (r.error) return null;
      return (
        <div className="toolcard">
          {head("rupee", "EMI quote")}
          <div><span className="faint small">Monthly EMI</span><div className="big">{inr(r.emi as number)}</div></div>
          <div className="kv"><span>Amount</span><b>{inr(r.amount as number)}</b><span>Tenure</span><b>{String(r.tenure_months)} months</b><span>Rate</span><b>{pct(r.rate_pct)}</b><span>Total interest</span><b>{inr(r.total_interest as number)}</b><span>Processing fee</span><b>{inr(r.processing_fee as number)}</b></div>
        </div>
      );
    case "book_callback":
      return r.booked ? <div className="toolcard">{head("calendar", "Callback booked")}<div><b>{String(r.scheduled_for_ist)}</b> IST</div></div> : null;
    case "escalate_human":
      return <div className="toolcard warn">{head("users", "Handed to a loan officer")}<div>Ticket <b>{String(r.ticket)}</b>. A person will follow up within one working day.</div></div>;
    case "opt_out":
      return <div className="toolcard">{head("lock", "Opted out")}<div>All follow-ups stopped.</div></div>;
    case "start_application":
      return r.application_link ? (
        <div className="toolcard ok">
          {head("file", "Application ready")}
          <div className="kv"><span>Amount</span><b>{inr(r.amount as number)}</b><span>EMI</span><b>{inr(r.emi as number)}</b></div>
          <Link className="btn acc sm" href={String(r.application_link)} target="_blank">Continue to KYC<Icon name="arrowUpRight" /></Link>
        </div>
      ) : null;
    default:
      return null;
  }
}

const EV: Record<string, { label: string; tone: string }> = {
  lead_created: { label: "Lead created", tone: "" },
  tool_call: { label: "Tool call", tone: "acc" },
  objection: { label: "Objection tagged", tone: "warn" },
  contradiction: { label: "Contradiction caught", tone: "warn" },
  guardrail_number: { label: "Number guardrail", tone: "bad" },
  discount_blocked: { label: "Discount blocked, escalated", tone: "bad" },
  discount_granted: { label: "Discount within cap", tone: "ok" },
  escalated: { label: "Escalated to human", tone: "warn" },
  escalation_resolved: { label: "Escalation resolved", tone: "ok" },
  callback_booked: { label: "Callback booked", tone: "acc" },
  opt_out: { label: "Opted out", tone: "bad" },
  api_failure: { label: "Model call failed", tone: "bad" },
  fallback_used: { label: "Fallback model answered", tone: "warn" },
  all_models_down: { label: "All models down", tone: "bad" },
  followup_sent: { label: "Follow-up sent", tone: "acc" },
  dropped: { label: "Dropped after 3 tries", tone: "bad" },
  application_started: { label: "Application started", tone: "ok" },
  application_submitted: { label: "Application submitted", tone: "ok" },
  ineligible: { label: "Not eligible", tone: "warn" },
};

export function EventLine({ e }: { e: EventRow }) {
  const meta = EV[e.type] ?? { label: e.type, tone: "" };
  const detail = e.type === "tool_call" ? `${e.data.name}(${JSON.stringify(e.data.input)})`
    : e.type === "objection" ? String(e.data.tag)
    : Object.keys(e.data).length ? JSON.stringify(e.data) : "";
  return (
    <div className="ev">
      <span className={`dot ${meta.tone}`} />
      <div><b>{meta.label}</b> <small>{ago(e.created_at)}</small>{detail && <code>{detail.slice(0, 260)}</code>}</div>
    </div>
  );
}
