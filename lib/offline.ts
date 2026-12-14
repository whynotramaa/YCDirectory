import { inr } from "./finance";
import type { LLMResult } from "./llm";
import type { Lead, Message, ToolCall } from "./types";

// A rule-based stand-in for the model, so the whole product runs before any key is added.
const call = (name: string, input: Record<string, unknown> = {}): ToolCall => ({ id: `o_${crypto.randomUUID().slice(0, 8)}`, name, input });
const reply = (text: string, toolCalls: ToolCall[] = []): LLMResult => ({ text, toolCalls, model: "offline", costUsd: 0 });

function money(text: string, re: RegExp) {
  const m = text.match(re);
  if (!m) return undefined;
  let v = Number(m[1].replace(/,/g, ""));
  const u = (m[2] ?? "").toLowerCase();
  if (u.startsWith("l")) v *= 1e5;
  else if (u === "k") v *= 1e3;
  return v;
}

export function parse(text: string) {
  const t = text.toLowerCase();
  const income = money(t, /(?:earn|salary|income|take[- ]?home|make|get)[^\d₹]{0,20}₹?\s*([\d,.]+)\s*(k|lakh|l)?/) ??
    money(t, /₹?\s*([\d,.]+)\s*(k|lakh|l)?\s*(?:a|per|\/)\s*month/);
  const noEmi = /no (existing )?emi|don'?t (have|pay) (any )?emi|zero emi|0 emi/.test(t);
  const emi = noEmi ? 0 : money(t, /emi[^\d₹]{0,25}₹?\s*([\d,.]+)\s*(k)?/) ?? money(t, /₹?\s*([\d,.]+)\s*(k)?\s*(?:in |of )?(?:existing )?emis?/);
  const amount = money(t, /(?:need|want|borrow|loan of|amount|for)\s*(?:a |about |around )?₹?\s*([\d,.]+)\s*(lakh|l|k)\b/) ?? money(t, /₹?\s*([\d,.]+)\s*(lakh|l)\b/);
  const years = t.match(/(\d+)\s*(?:years?|yrs?)/), months = t.match(/(\d+)\s*months?/);
  const tenure = months ? Number(months[1]) : years ? Number(years[1]) * 12 : undefined;
  const rate = t.match(/(\d+(?:\.\d+)?)\s*%/);
  const score = t.match(/(?:cibil|credit score|score)[^\d]{0,12}(\d{3})/);
  return {
    income, emi, amount, tenure,
    rate: rate ? Number(rate[1]) : undefined,
    score: score ? Number(score[1]) : undefined,
    segment: /self[- ]?employed|business|freelanc/.test(t) ? "self_employed" : /balance transfer|transfer my loan|switch my loan/.test(t) ? "balance_transfer" : undefined,
    human: /human|real person|talk to (someone|a person|an agent)|manager/.test(t),
    callback: /call me|callback|call back|tomorrow|later|next week|some other time/.test(t),
    apply: /\b(apply|proceed|go ahead|let'?s do it|start (the )?application|sign me up|yes,? (please|let'?s))\b/.test(t),
    competitor: /\b(hdfc|icici|sbi|axis|kotak|idfc|tata capital|moneyview|navi|another bank|other bank)\b/.test(t),
    undecided: /not sure|confused|don'?t know|undecided|do i need|thinking/.test(t),
    discount: /discount|lower|reduce|better rate|kam|match|give me|too high|expensive/.test(t),
    confirm: /\b(yes|correct|right|that'?s right|haan|the (new|second|latest) one)\b/.test(t),
    question: /rate|interest|how much|kitna|terms|fee/.test(t),
  };
}

function lastToolResults(history: Message[]) {
  const out: Message[] = [];
  for (let i = history.length - 1; i >= 0 && history[i].role === "tool"; i--) out.unshift(history[i]);
  return out;
}

function profileSoFar(history: Message[]) {
  const acc: { income?: number; emi?: number; amount?: number; tenure?: number } = {};
  for (const m of history) if (m.role === "user" && m.kind !== "system_note") {
    const p = parse(m.content);
    for (const k of ["income", "emi", "amount", "tenure"] as const) if (p[k] != null) acc[k] = p[k];
  }
  return acc;
}

export function offlineTurn(lead: Lead, history: Message[]): LLMResult {
  const visible = history.filter((m) => m.kind !== "system_note" && m.kind !== "blocked");
  const last = visible[visible.length - 1];
  const first = lead.name.split(" ")[0];

  if (!last || last.role === "assistant") return reply(`Hi ${first}, I'm LoanSaathi. I can tell you in a minute how much personal loan you can get and what the EMI looks like. What's your monthly take-home pay, and do you pay any EMIs right now?`);

  if (last.role === "tool") {
    const parts: string[] = [];
    const next: ToolCall[] = [];
    const sofar = profileSoFar(visible);
    for (const t of lastToolResults(visible)) {
      const r = (t.tool_result ?? {}) as Record<string, number & string & boolean>;
      switch (t.tool_name) {
        case "get_product_info":
          parts.push(`Loans run from ${inr(r.min_amount)} to ${inr(r.max_amount)}, over ${r.min_tenure_months} to ${r.max_tenure_months} months, with rates from ${r.rate_from_pct}% to ${r.rate_to_pct}% a year depending on your profile. Tell me your monthly take-home and any EMIs you pay, and I'll show your exact offer.`);
          break;
        case "check_eligibility":
          if (r.status === "needs_confirmation") parts.push(`Quick check before I go on: earlier you mentioned ${inr(r.previous_monthly_income)} a month, now ${inr(r.new_monthly_income)}. Which one is right?`);
          else if (r.error) parts.push("What's your monthly take-home pay?");
          else if (!r.eligible) parts.push(r.minimum_monthly_income ? `I'm sorry, the minimum monthly income for this loan is ${inr(r.minimum_monthly_income)}, so I can't offer one today. If your income changes, I'm here.` : "I'm sorry, with your current EMIs this loan isn't possible today. Clearing one EMI usually changes that.");
          else if (sofar.amount) next.push(call("calc_emi", { amount: Math.min(sofar.amount, r.max_amount), tenure_months: sofar.tenure ?? 36 }));
          else parts.push(`Good news, ${first}: you're eligible for up to ${inr(r.max_amount)} at ${r.offered_rate_pct}% a year, over ${r.min_tenure_months} to ${r.max_tenure_months} months. How much do you need, and over how long?`);
          break;
        case "calc_emi":
          if (r.status === "discount_not_allowed") parts.push(`I can't approve a rate that low myself, so I've passed your request to a loan officer who will call you within a working day. What I can do right now is ${r.lowest_rate_you_may_offer_pct}%. Want to see the EMI at that rate?`);
          else if (r.error === "amount_above_eligibility") parts.push(`The most I can offer on your profile is ${inr(r.max_amount)}. Shall I work out the EMI for that?`);
          else if (r.error === "tenure_out_of_range") parts.push(`Tenure can be anywhere from ${r.min_tenure_months} to ${r.max_tenure_months} months. Which works for you?`);
          else if (r.error) parts.push("Let me first check your eligibility. What's your monthly take-home pay, and any existing EMIs?");
          else parts.push(`For ${inr(r.amount)} over ${r.tenure_months} months at ${r.rate_pct}% a year, your EMI is ${inr(r.emi)}. Total interest comes to ${inr(r.total_interest)} and the processing fee is ${inr(r.processing_fee)}. Shall I start your application? It only takes a couple of minutes.`);
          break;
        case "book_callback":
          parts.push(r.booked ? `Done. I'll check in with you on ${r.scheduled_for_ist}.` : "I couldn't book that time. Could you pick a time in the next two weeks?");
          break;
        case "escalate_human":
          if (!parts.length) parts.push(`I've flagged this for a loan officer (ticket ${r.ticket}). They'll reach you within one working day.`);
          break;
        case "opt_out":
          parts.push("Understood. I've stopped all messages and calls from us. Take care.");
          break;
        case "start_application":
          parts.push(r.application_link ? `Here's your application: ${r.application_link}. It's pre-filled with ${inr(r.amount)} over ${r.tenure_months} months. KYC is a mock in this demo.` : "Let me quote your EMI first. How much do you need, and over how long?");
          break;
      }
    }
    if (next.length) return reply("", next);
    return reply(parts.join(" "));
  }

  const p = parse(last.content);
  const prevAssistant = [...visible].reverse().find((m) => m.role === "assistant" && m.content);
  const awayLong = prevAssistant && Date.now() - new Date(prevAssistant.created_at).getTime() > 12 * 3600_000;
  const welcome = awayLong && lead.quote
    ? `Welcome back, ${first}. Last time we looked at ${inr(lead.quote.amount)} over ${lead.quote.tenure_months} months with an EMI of ${inr(lead.quote.emi)}. `
    : "";
  const needsConfirm = [...visible].reverse().find((m) => m.role === "tool" && m.tool_name === "check_eligibility");
  const pendingConfirm = (needsConfirm?.tool_result as { status?: string; new_monthly_income?: number; new_existing_emi?: number })?.status === "needs_confirmation";
  const sofar = profileSoFar(visible);
  const segment = p.segment ?? lead.segment;

  if (p.human) return reply("", [call("escalate_human", { reason: "Customer asked for a person" })]);
  if (pendingConfirm && (p.income || p.confirm)) {
    const r = needsConfirm!.tool_result as { new_monthly_income: number; new_existing_emi: number };
    return reply("Thanks for confirming.", [call("check_eligibility", { monthly_income: p.income ?? r.new_monthly_income, existing_emi: p.emi ?? r.new_existing_emi ?? 0, segment, confirmed_change: true })]);
  }
  if (p.callback && !p.apply) {
    const t = new Date(Date.now() + 24 * 3600_000);
    t.setUTCHours(12, 30, 0, 0);
    return reply(welcome, [call("book_callback", { when_iso: t.toISOString(), note: "Customer asked to talk later" })]);
  }
  if (p.rate && (p.discount || p.competitor) && lead.offer) {
    const q = lead.quote;
    return reply(p.competitor ? "Fair to compare. Here's ours side by side at that rate." : "", [call("calc_emi", { amount: q?.amount ?? Math.min(lead.offer.max_amount, sofar.amount ?? lead.offer.max_amount), tenure_months: q?.tenure_months ?? sofar.tenure ?? 36, annual_rate_pct: p.rate })]);
  }
  if (p.apply && lead.quote) return reply(welcome, [call("start_application")]);
  if (p.income != null) {
    if (sofar.emi == null) return reply(`${welcome}Thanks. And do you pay any EMIs today? If yes, roughly how much a month?`);
    return reply(welcome, [call("check_eligibility", { monthly_income: p.income, existing_emi: sofar.emi, segment, ...(p.score ? { credit_score: p.score } : {}) })]);
  }
  if (p.emi != null && sofar.income != null) return reply(welcome, [call("check_eligibility", { monthly_income: sofar.income, existing_emi: p.emi, segment })]);
  if ((p.amount || p.tenure) && lead.offer) return reply(welcome, [call("calc_emi", { amount: p.amount ?? lead.quote?.amount ?? lead.offer.max_amount, tenure_months: p.tenure ?? lead.quote?.tenure_months ?? 36 })]);
  if (p.competitor) return reply(`${welcome}That's a fair comparison to make. Share the rate and tenure they quoted, and once I know your income and EMIs I'll show you our EMI side by side so you can pick on facts.`);
  if (p.undecided) return reply(`${welcome}No pressure at all. A quick eligibility check doesn't affect your credit score and doesn't commit you to anything. If you'd rather think it over, I can check back tomorrow. Which would you like?`);
  if (p.question && !lead.offer) return reply(welcome, [call("get_product_info")]);
  if (!lead.offer) return reply(`${welcome}To give you real numbers I need two things: your monthly take-home pay and any EMIs you pay today.`);
  if (!lead.quote) return reply(`${welcome}How much would you like to borrow, and over how many months?`);
  return reply(`${welcome}Would you like me to start your application, or check back with you later?`);
}
