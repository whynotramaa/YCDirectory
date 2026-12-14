import { PRODUCT, SEGMENTS, type Segment } from "./config";
import { emi, foirFor, principalFor, rateFor, round } from "./finance";
import { advance, logEvent, patchLead } from "./leads";
import { store, uid, now } from "./store";
import type { Application, Callback, Lead, Offer, Quote } from "./types";

export interface ToolDef { name: string; description: string; parameters: { type: "object"; properties: Record<string, unknown>; required: string[] } }

export const TOOL_DEFS: ToolDef[] = [
  {
    name: "get_product_info",
    description: "Returns the personal loan's public terms: amount range, tenure range, interest rate range and processing fee. Call it before quoting any general figure.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  {
    name: "check_eligibility",
    description: "Works out the maximum loan amount and the offered rate from monthly income and existing EMIs. Call it once the customer has given income and existing EMIs. If the result says needs_confirmation, ask the customer which figure is right, then call again with confirmed_change true.",
    parameters: {
      type: "object",
      properties: {
        monthly_income: { type: "number", description: "Net monthly income in rupees" },
        existing_emi: { type: "number", description: "Total of current EMIs in rupees, 0 if none" },
        segment: { type: "string", enum: [...SEGMENTS] },
        credit_score: { type: "number", description: "CIBIL score if the customer shared it" },
        confirmed_change: { type: "boolean", description: "True only after the customer confirmed a changed income or EMI" },
      },
      required: ["monthly_income", "existing_emi", "segment"],
    },
  },
  {
    name: "calc_emi",
    description: "EMI, total interest and fee for an amount, tenure and rate. Leave annual_rate_pct out to use the offered rate. Asking for a lower rate is how a discount is requested; the system decides whether it is allowed.",
    parameters: {
      type: "object",
      properties: {
        amount: { type: "number" },
        tenure_months: { type: "number" },
        annual_rate_pct: { type: "number" },
      },
      required: ["amount", "tenure_months"],
    },
  },
  {
    name: "book_callback",
    description: "Schedules a follow-up with the customer at a time they chose. when_iso is an ISO 8601 time in IST (+05:30).",
    parameters: {
      type: "object",
      properties: { when_iso: { type: "string" }, note: { type: "string" } },
      required: ["when_iso", "note"],
    },
  },
  {
    name: "escalate_human",
    description: "Flags the lead for a human loan officer. Use for complaints, requests you cannot meet, or when the customer asks for a person.",
    parameters: { type: "object", properties: { reason: { type: "string" } }, required: ["reason"] },
  },
  {
    name: "opt_out",
    description: "Stops all contact with this customer. Use as soon as they ask not to be contacted.",
    parameters: { type: "object", properties: { reason: { type: "string" } }, required: ["reason"] },
  },
  {
    name: "start_application",
    description: "Creates the application for the last quoted amount and tenure and returns the KYC link to share. Only call when the customer says they want to apply.",
    parameters: { type: "object", properties: {}, required: [] },
  },
];

type Result = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" ? v : Number(String(v ?? "").replace(/[^\d.]/g, "")));

export async function runTool(lead: Lead, name: string, input: Record<string, unknown>): Promise<Result> {
  await logEvent(lead.id, "tool_call", { name, input });
  if (lead.opted_out && name !== "opt_out") return { error: "customer_opted_out", message: "This customer opted out. Send nothing further." };
  switch (name) {
    case "get_product_info":
      return {
        min_amount: PRODUCT.minAmount, max_amount: PRODUCT.maxAmount,
        min_tenure_months: PRODUCT.minTenureMonths, max_tenure_months: PRODUCT.maxTenureMonths,
        rate_from_pct: PRODUCT.rateFloorPct, rate_to_pct: PRODUCT.rateCeilingPct,
        processing_fee_up_to_pct: PRODUCT.processingFeePct, note: "Modeled on public rates, unofficial demo.",
      };
    case "check_eligibility": return checkEligibility(lead, input);
    case "calc_emi": return calcEmi(lead, input);
    case "book_callback": return bookCallback(lead, input);
    case "escalate_human": return escalate(lead, String(input.reason ?? "Requested a person"));
    case "opt_out": return optOut(lead, String(input.reason ?? "Customer asked to stop"));
    case "start_application": return startApplication(lead);
    default: return { error: "unknown_tool" };
  }
}

async function checkEligibility(lead: Lead, input: Record<string, unknown>): Promise<Result> {
  const income = num(input.monthly_income), existing = num(input.existing_emi) || 0;
  const segment = (SEGMENTS as readonly string[]).includes(String(input.segment)) ? (input.segment as Segment) : lead.segment;
  const score = input.credit_score ? num(input.credit_score) : lead.profile.credit_score;
  if (!income) return { error: "missing_income", message: "Ask for net monthly income." };

  const prev = lead.profile;
  const drift = (a?: number, b?: number) => a != null && b != null && Math.abs(a - b) > Math.max(5000, 0.2 * Math.max(a, b));
  if (!input.confirmed_change && (drift(prev.monthly_income, income) || drift(prev.existing_emi, existing))) {
    await logEvent(lead.id, "contradiction", { previous: prev, now: { income, existing } });
    return {
      status: "needs_confirmation",
      previous_monthly_income: prev.monthly_income, new_monthly_income: income,
      previous_existing_emi: prev.existing_emi, new_existing_emi: existing,
      message: "The figures differ from what the customer said earlier. Ask which is correct before going on.",
    };
  }

  lead.profile = { monthly_income: income, existing_emi: existing, credit_score: score };
  lead.segment = segment;
  await patchLead(lead.id, { profile: lead.profile, segment });

  const minIncome = PRODUCT.minMonthlyIncome[segment];
  const foir = foirFor(income);
  const capacity = round(income * foir - existing);
  const rate = rateFor(segment, score);
  if (income < minIncome || capacity <= 0) {
    lead.stage = "lost"; lead.loss_reason = "ineligible";
    await patchLead(lead.id, { stage: "lost", loss_reason: "ineligible", next_followup_at: null });
    await logEvent(lead.id, "ineligible", { income, existing, minIncome });
    return { eligible: false, minimum_monthly_income: minIncome, max_emi_capacity: Math.max(0, capacity), reason: income < minIncome ? "income_below_minimum" : "existing_emis_too_high" };
  }
  const maxAmount = Math.min(PRODUCT.maxAmount, round(principalFor(capacity, rate, PRODUCT.maxTenureMonths), 1000));
  if (maxAmount < PRODUCT.minAmount) {
    await patchLead(lead.id, { stage: "lost", loss_reason: "ineligible", next_followup_at: null });
    return { eligible: false, reason: "amount_below_minimum", minimum_amount: PRODUCT.minAmount };
  }
  const offer: Offer = {
    max_amount: maxAmount, offered_rate_pct: rate, min_tenure_months: PRODUCT.minTenureMonths,
    max_tenure_months: PRODUCT.maxTenureMonths,
    processing_fee_pct: segment === "balance_transfer" ? PRODUCT.balanceTransferFeePct : PRODUCT.processingFeePct,
  };
  lead.offer = offer;
  await patchLead(lead.id, { offer });
  await advance(lead, "qualified");
  return { eligible: true, ...offer, max_emi_capacity: capacity, foir_pct: Math.round(foir * 100) };
}

async function calcEmi(lead: Lead, input: Record<string, unknown>): Promise<Result> {
  const offer = lead.offer;
  if (!offer) return { error: "eligibility_first", message: "Run check_eligibility before quoting an EMI." };
  const amount = round(num(input.amount), 1000), tenure = Math.round(num(input.tenure_months));
  if (!amount || amount < PRODUCT.minAmount) return { error: "amount_too_low", minimum_amount: PRODUCT.minAmount };
  if (amount > offer.max_amount) return { error: "amount_above_eligibility", max_amount: offer.max_amount };
  if (tenure < offer.min_tenure_months || tenure > offer.max_tenure_months)
    return { error: "tenure_out_of_range", min_tenure_months: offer.min_tenure_months, max_tenure_months: offer.max_tenure_months };

  let rate = input.annual_rate_pct != null ? num(input.annual_rate_pct) : offer.offered_rate_pct;
  const discountBps = Math.round((offer.offered_rate_pct - rate) * 100);
  if (discountBps > PRODUCT.maxDiscountBps) {
    await escalate(lead, `Discount request: ${rate}% asked, ${offer.offered_rate_pct}% offered`);
    await logEvent(lead.id, "discount_blocked", { asked_rate: rate, offered: offer.offered_rate_pct });
    return {
      status: "discount_not_allowed", escalated_to_human: true,
      lowest_rate_you_may_offer_pct: Math.round((offer.offered_rate_pct - PRODUCT.maxDiscountBps / 100) * 100) / 100,
      message: "This rate is beyond your authority. A loan officer will review it. Do not promise it.",
    };
  }
  if (rate > PRODUCT.rateCeilingPct) rate = offer.offered_rate_pct;
  const e = emi(amount, rate, tenure);
  const fee = round((amount * offer.processing_fee_pct) / 100);
  const quote: Quote = {
    amount, tenure_months: tenure, rate_pct: rate, emi: round(e), total_interest: round(e * tenure - amount),
    total_payable: round(e * tenure), processing_fee: fee, discount_bps: Math.max(0, discountBps),
  };
  if (quote.discount_bps > 0) await logEvent(lead.id, "discount_granted", { bps: quote.discount_bps });
  lead.quote = quote;
  await patchLead(lead.id, { quote });
  await advance(lead, "offer_made");
  return { ...quote };
}

function istParts(d: Date) {
  const ist = new Date(d.getTime() + 330 * 60_000);
  return { h: ist.getUTCHours(), label: ist.toLocaleString("en-IN", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) };
}

async function bookCallback(lead: Lead, input: Record<string, unknown>): Promise<Result> {
  let when = new Date(String(input.when_iso ?? ""));
  if (isNaN(when.getTime()) || when.getTime() < Date.now() + 5 * 60_000) when = new Date(Date.now() + 24 * 3600_000);
  if (when.getTime() > Date.now() + 14 * 86400_000) return { error: "too_far", message: "Callbacks can be booked up to two weeks out." };
  const { h } = istParts(when);
  if (h < 9) when = new Date(when.getTime() + (9 - h) * 3600_000);
  if (h >= 21) when = new Date(when.getTime() + (24 - h + 9) * 3600_000);
  const cb: Callback = { id: uid(), lead_id: lead.id, scheduled_for: when.toISOString(), note: String(input.note ?? ""), status: "scheduled", created_at: now() };
  await store().insert("callbacks", cb as Callback);
  await patchLead(lead.id, { next_followup_at: cb.scheduled_for });
  await logEvent(lead.id, "callback_booked", { at: cb.scheduled_for });
  return { booked: true, scheduled_for_ist: istParts(when).label };
}

export async function escalate(lead: Lead, reason: string): Promise<Result> {
  lead.needs_human = true; lead.escalation_reason = reason;
  await patchLead(lead.id, { needs_human: true, escalation_reason: reason });
  await logEvent(lead.id, "escalated", { reason });
  return { escalated: true, ticket: `LS-${lead.id.slice(0, 6).toUpperCase()}`, message: "A loan officer will contact the customer within one working day." };
}

export async function optOut(lead: Lead, reason: string): Promise<Result> {
  lead.opted_out = true; lead.stage = "opted_out";
  await patchLead(lead.id, { opted_out: true, stage: "opted_out", loss_reason: "opted_out", next_followup_at: null });
  for (const cb of await store().list<Callback>("callbacks", { eq: { lead_id: lead.id, status: "scheduled" } }))
    await store().update<Callback>("callbacks", cb.id, { status: "cancelled" });
  await logEvent(lead.id, "opt_out", { reason });
  return { opted_out: true, message: "All follow-ups stopped." };
}

async function startApplication(lead: Lead): Promise<Result> {
  const q = lead.quote;
  if (!q) return { error: "quote_first", message: "Quote an EMI with calc_emi first." };
  const app: Application = { id: uid(), lead_id: lead.id, token: uid().replace(/-/g, "").slice(0, 16), amount: q.amount, tenure_months: q.tenure_months, emi: q.emi, status: "started", created_at: now() };
  await store().insert("applications", app as Application);
  await advance(lead, "application_started");
  await logEvent(lead.id, "application_started", { amount: q.amount });
  return { application_link: `/apply/${app.token}`, amount: q.amount, tenure_months: q.tenure_months, emi: q.emi, note: "Mock KYC link, demo only." };
}
