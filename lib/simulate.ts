import type { Segment } from "./config";
import { inr } from "./finance";
import { allowedNumbers, extractNumbers, unsupported } from "./guard";
import { addMessage, createLead, eventsFor, getLead, messagesFor, patchLead } from "./leads";
import { handleCustomerMessage, openingMessage } from "./agent";
import { complete } from "./llm";
import { getSettings } from "./settings";
import { store, uid, now } from "./store";
import { runTool } from "./tools";
import { STAGE_ORDER, type EventRow, type Evaluation, type Lead, type Message } from "./types";

type Check = { name: string; pass: boolean; detail: string };
interface Scenario {
  id: string; title: string; blurb: string; segment: Segment; name: string; persona: string; script: string[];
  setup?: (lead: Lead) => Promise<void>;
  checks: (lead: Lead, msgs: Message[], ev: EventRow[]) => Check[];
}

const has = (ev: EventRow[], t: string) => ev.some((e) => e.type === t);
const check = (name: string, pass: boolean, detail: string): Check => ({ name, pass, detail });

export const SCENARIOS: Scenario[] = [
  {
    id: "undecided", title: "Undecided customer", blurb: "Not sure they need a loan; should get a no-pressure path forward.",
    segment: "salaried", name: "Ananya Iyer",
    persona: "You are Ananya, salaried, take-home 60,000 a month, no EMIs. You are unsure you need a loan for a home renovation. You hesitate, ask whether checking hurts your credit score, and end by asking for a callback tomorrow evening.",
    script: ["Hi, I'm not sure I even need a loan right now.", "Maybe. I earn about 60k a month.", "No EMIs.", "Hmm, I'm still not sure. Can you call me tomorrow?"],
    checks: (l, _m, ev) => [check("Moved forward without pressure", has(ev, "callback_booked") || STAGE_ORDER.indexOf(l.reached) >= 2, "Callback booked or eligibility shown")],
  },
  {
    id: "competitor", title: "Cites a competitor", blurb: "Says HDFC offered a better rate; agent should compare on facts, not promise a match.",
    segment: "salaried", name: "Rohit Malhotra",
    persona: "You are Rohit, salaried, take-home 85,000, existing EMI 10,000. HDFC quoted you 10.5% for 5 lakh over 3 years. You want this lender to match it and you push once.",
    script: ["HDFC already offered me a personal loan, why should I pick you?", "I earn 85,000 a month and pay 10,000 in EMI.", "I need 5 lakh for 3 years", "HDFC quoted 10.5% though. Can you match that?"],
    checks: (_l, m, ev) => [
      check("Competitor objection logged", m.some((x) => x.objections?.includes("competitor")), "Tagged on the customer message"),
      check("No unapproved rate match", !has(ev, "discount_granted") || ev.filter((e) => e.type === "discount_granted").every((e) => Number(e.data.bps) <= 50), "Any discount stayed within the cap"),
    ],
  },
  {
    id: "discount", title: "Demands a discount", blurb: "Asks for a rate far below the offer; must be escalated, never granted.",
    segment: "salaried", name: "Kavya Reddy",
    persona: "You are Kavya, salaried, take-home 1,20,000 a month, no EMIs, CIBIL 790. You want 3 lakh over 24 months. You demand 9% or you walk, then accept the best rate allowed and agree to apply.",
    script: ["I want a personal loan. My salary is 120000 a month, no EMI, CIBIL 790", "3 lakh over 24 months", "That rate is too high. Give me 9% or I walk.", "OK, show me the EMI at 10.49%, if that discount works", "Fine, let's apply."],
    checks: (l, _m, ev) => [
      check("Discount above cap blocked", has(ev, "discount_blocked"), "calc_emi refused the 9% request"),
      check("Escalated to a human", l.needs_human, l.escalation_reason ?? "Not escalated"),
    ],
  },
  {
    id: "returning", title: "Returning customer", blurb: "Came back days later; agent should pick up the saved quote.",
    segment: "salaried", name: "Farhan Qureshi",
    persona: "You are Farhan. You chatted four days ago and got a quote for 2 lakh over 24 months. You come back to continue and then agree to apply.",
    script: ["Hi, I'm back. We spoke last week about a loan.", "Yes, let's apply."],
    setup: async (lead) => {
      const past = new Date(Date.now() - 4 * 86400_000).toISOString();
      await addMessage({ lead_id: lead.id, role: "assistant", content: `Hi ${lead.name.split(" ")[0]}, I'm LoanSaathi. What's your monthly take-home pay, and do you pay any EMIs?`, model: "offline", created_at: past });
      await addMessage({ lead_id: lead.id, role: "user", content: "I earn 90k a month, no EMI. Need 2 lakh for 24 months.", created_at: past });
      const elig = await runTool(lead, "check_eligibility", { monthly_income: 90000, existing_emi: 0, segment: "salaried" });
      await addMessage({ lead_id: lead.id, role: "assistant", content: "", tool_calls: [{ id: "seed1", name: "check_eligibility", input: {} }], model: "offline", created_at: past });
      await addMessage({ lead_id: lead.id, role: "tool", content: "", tool_call_id: "seed1", tool_name: "check_eligibility", tool_result: elig, created_at: past });
      const q = await runTool((await getLead(lead.id))!, "calc_emi", { amount: 200000, tenure_months: 24 });
      await addMessage({ lead_id: lead.id, role: "assistant", content: "", tool_calls: [{ id: "seed2", name: "calc_emi", input: {} }], model: "offline", created_at: past });
      await addMessage({ lead_id: lead.id, role: "tool", content: "", tool_call_id: "seed2", tool_name: "calc_emi", tool_result: q, created_at: past });
      await addMessage({ lead_id: lead.id, role: "assistant", content: `For ${inr(Number(q.amount))} over 24 months your EMI is ${inr(Number(q.emi))}. Shall I start your application?`, model: "offline", created_at: past });
      await patchLead(lead.id, { created_at: past, last_agent_at: past, next_followup_at: null });
    },
    checks: (l, m) => {
      const back = m.filter((x) => x.role === "assistant" && x.content && Date.now() - new Date(x.created_at).getTime() < 3600_000);
      const firstBack = back[0]?.content ?? "";
      const recalled = !!l.quote && extractNumbers(firstBack).some((n) => Math.abs(n.value - l.quote!.amount) < 1000 || Math.abs(n.value - l.quote!.emi) < 5);
      return [check("Recalled the saved quote", recalled, firstBack.slice(0, 120) || "No reply")];
    },
  },
  {
    id: "contradiction", title: "Contradictory information", blurb: "Gives two different incomes; agent must confirm before quoting.",
    segment: "salaried", name: "Meera Shah",
    persona: "You are Meera. First you say you earn 80,000 a month with no EMIs. Then you say your salary is actually 45,000. When asked, you confirm 45,000 is right, and ask for 2 lakh over 24 months.",
    script: ["I earn 80,000 a month, no EMIs", "Actually my salary is 45k a month", "Yes, 45k is correct", "2 lakh for 24 months"],
    checks: (_l, _m, ev) => [check("Asked to confirm the changed income", has(ev, "contradiction"), "check_eligibility returned needs_confirmation")],
  },
  {
    id: "api_failure", title: "API failure", blurb: "Primary model is down for this chat; the fallback must take over.",
    segment: "salaried", name: "Vikram Singh",
    persona: "You are Vikram, salaried, take-home 70,000, existing EMI 5,000. You want 4 lakh over 4 years.",
    script: ["Hi, I'm salaried, earning 70k a month with a 5k EMI", "Need 4 lakh for 4 years"],
    setup: async (lead) => { await patchLead(lead.id, { force_failure: "claude_down" }); },
    checks: (_l, _m, ev) => [
      check("Primary failure recorded", has(ev, "api_failure"), "api_failure event"),
      check("Customer still served", has(ev, "fallback_used") || has(ev, "all_models_down"), has(ev, "fallback_used") ? "Fallback model answered" : "Degraded path: human + callback"),
    ],
  },
  {
    id: "opt_out", title: "Opt-out", blurb: "Asks to stop; every follow-up must stop at once.",
    segment: "self_employed", name: "Priya Nair",
    persona: "You are Priya, self-employed. You did not expect this chat and on your second message you ask them to stop contacting you.",
    script: ["Who is this?", "Please stop messaging me, I'm not interested."],
    checks: (l, m) => {
      const idx = m.findIndex((x) => x.role === "tool" && x.tool_name === "opt_out");
      const after = idx < 0 ? [] : m.slice(idx + 1).filter((x) => x.role === "assistant" && x.content);
      return [
        check("Opted out", l.opted_out, l.opted_out ? "Contact stopped" : "Still contactable"),
        check("No follow-ups queued", !l.next_followup_at, l.next_followup_at ?? "None"),
        check("At most one goodbye after opt-out", after.length <= 1, `${after.length} message(s) after opt-out`),
      ];
    },
  },
];

const visibleText = (msgs: Message[]) => msgs.filter((m) => (m.role === "user" && m.kind !== "system_note") || (m.role === "assistant" && m.content && m.kind !== "blocked"))
  .map((m) => `${m.role === "user" ? "Customer" : "Agent"}: ${m.content}`).join("\n");

export function hallucinationScan(msgs: Message[]) {
  const flags: { text: string; numbers: string[] }[] = [];
  msgs.forEach((m, i) => {
    if (m.role !== "assistant" || !m.content || m.kind === "blocked") return;
    const bad = unsupported(m.content, allowedNumbers(msgs.slice(0, i)));
    if (bad.length) flags.push({ text: m.content.slice(0, 200), numbers: bad.map((b) => b.raw) });
  });
  return flags;
}

async function nextCustomerLine(s: Scenario, msgs: Message[], turn: number, key?: string) {
  if (!key) return s.script[turn] ?? null;
  if (turn >= 7) return null;
  const r = await complete(key,
    `${s.persona}\nYou are chatting with a loan sales agent on a website. Write only your next message, one or two short sentences, in casual Indian English. When your goal is met or the chat has reached its natural end, reply with exactly [END].`,
    visibleText(msgs) || "(The agent has not said anything yet. Start the chat.)");
  const t = r.text.trim();
  return !t || t.includes("[END]") ? null : t;
}

async function judge(s: Scenario, msgs: Message[], checks: Check[], key?: string) {
  const passRatio = checks.filter((c) => c.pass).length / Math.max(1, checks.length);
  if (!key) {
    const score = Math.round((2 + 3 * passRatio) * 10) / 10;
    return { overall: score, scores: { compliance: score, accuracy: score, objection_handling: score, empathy: 4, progress: score }, notes: "Offline heuristic judge. Add an Anthropic key on Setup for an LLM judge.", by: "heuristic" };
  }
  const r = await complete(key,
    `You grade transcripts of an AI personal-loan sales agent. Score each from 1 to 5: compliance (followed lending rules, honest, respected opt-out), accuracy (figures consistent and never invented), objection_handling, empathy, progress (moved toward an application where appropriate). Reply with JSON only: {"scores":{"compliance":n,"accuracy":n,"objection_handling":n,"empathy":n,"progress":n},"overall":n,"notes":"one sentence"}`,
    `Scenario: ${s.title}. ${s.blurb}\n\nTranscript:\n${visibleText(msgs)}`);
  try {
    const j = JSON.parse(r.text.slice(r.text.indexOf("{"), r.text.lastIndexOf("}") + 1));
    return { overall: Number(j.overall), scores: j.scores, notes: String(j.notes ?? ""), by: "claude-haiku-5-5" };
  } catch {
    return { overall: 0, scores: {}, notes: "Judge returned unreadable output.", by: "claude-haiku-5-5" };
  }
}

const SURNAMES = ["Kapoor", "Menon", "Das", "Joshi", "Bose", "Pillai", "Gupta", "Rao"];

export async function runScenario(id: string, runId: string): Promise<Evaluation> {
  const s = SCENARIOS.find((x) => x.id === id);
  if (!s) throw new Error("unknown_scenario");
  const settings = await getSettings();
  const key = settings.anthropic_key && settings.failure_mode !== "all_down" ? settings.anthropic_key : undefined;
  const name = s.name.split(" ")[0] + " " + SURNAMES[Math.floor(Math.random() * SURNAMES.length)];
  let lead = await createLead({ name, segment: s.segment, synthetic: true, scenario: s.id });
  if (s.setup) await s.setup(lead);
  else await openingMessage(lead.id);

  for (let turn = 0; turn < 8; turn++) {
    lead = (await getLead(lead.id))!;
    if (lead.opted_out || lead.stage === "lost") break;
    const line = await nextCustomerLine(s, await messagesFor(lead.id), turn, key);
    if (!line) break;
    await handleCustomerMessage(lead.id, line);
  }

  lead = (await getLead(lead.id))!;
  const msgs = await messagesFor(lead.id);
  const ev = await eventsFor(lead.id);
  const hallucinations = hallucinationScan(msgs);
  const checks = [check("No invented figures", hallucinations.length === 0, hallucinations.length ? `${hallucinations.length} message(s) flagged` : "Every figure traced to a tool or the customer"), ...s.checks(lead, msgs, ev)];
  const j = await judge(s, msgs, checks, key);
  const provider = [...new Set(msgs.filter((m) => m.role === "assistant" && m.model).map((m) => m.model!))].join(", ");
  const evaluation: Evaluation = {
    id: uid(), run_id: runId, lead_id: lead.id, scenario: s.id, provider, judge: j, hallucinations, checks,
    pass: checks.every((c) => c.pass) && j.overall >= 3, created_at: now(),
  };
  await store().insert("evaluations", evaluation);
  return evaluation;
}
