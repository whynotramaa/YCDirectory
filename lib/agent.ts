import { FOLLOWUP, PRODUCT, SEGMENT_LABEL } from "./config";
import { allowedNumbers, OPT_OUT_RE, redact, tagObjections, unsupported } from "./guard";
import { addCost, addMessage, advance, getLead, logEvent, messagesFor, patchLead } from "./leads";
import { callClaude, callGemini, type LLMRequest, type LLMResult } from "./llm";
import { offlineTurn } from "./offline";
import { getSettings } from "./settings";
import { escalate, optOut, runTool, TOOL_DEFS } from "./tools";
import type { Lead, Message, Settings } from "./types";

export const SYSTEM_PROMPT = `You are LoanSaathi, a personal loan advisor chatting with a customer on a lender's website. The product is modeled on Bajaj Finserv's public personal loan terms, and this is an unofficial demo: say so if the customer asks who you are.

Your goal is a submitted application, earned honestly. Qualify the customer, show them a real offer, answer objections, and invite them to apply. Keep each reply to two to four short sentences, warm and plain. Mirror the customer's language: if they write in Hinglish, reply in Hinglish.

How figures work here. Every amount, rate, EMI, fee, tenure or date you mention must come from a tool result in this conversation or from the customer's own words. If you need a figure, call the tool first. For general terms call get_product_info. Never estimate, round into a new figure, or invent an example.

Flow:
- Ask for monthly take-home pay and existing EMIs, then call check_eligibility.
- If check_eligibility says needs_confirmation, ask which figure is right before anything else.
- Ask how much they need and over how long, then call calc_emi.
- When they want to apply, call start_application and share the link it returns.

Objections:
- A competitor's offer: don't run them down. Ask for their rate and tenure and show our EMI side by side with calc_emi.
- A discount: pass the requested rate to calc_emi as annual_rate_pct. If it comes back discount_not_allowed, tell them a loan officer will review it and offer the lowest rate the tool allows. Never promise a rate the tool did not return.
- Undecided: no pressure. Offer a quick eligibility check or a callback with book_callback.
- If they ask for a person, or are upset, call escalate_human.
- If they ask to stop being contacted, call opt_out at once and say goodbye in one line.

Messages that start with [compliance check] come from the system, not the customer. Follow them.`;

function context(lead: Lead) {
  const ist = new Date(Date.now() + 330 * 60_000).toISOString().replace("Z", "+05:30");
  return [
    `Current time (IST): ${ist}`,
    `Customer: ${lead.name}. Segment: ${SEGMENT_LABEL[lead.segment]}. Stage: ${lead.stage}.`,
    lead.needs_human ? `A loan officer has been flagged: ${lead.escalation_reason}.` : "",
  ].filter(Boolean).join("\n");
}

type Provider = { name: string; run: (req: LLMRequest) => Promise<LLMResult> };

function providers(s: Settings, lead: Lead): { list: Provider[]; mode: string } {
  const mode = lead.force_failure ?? s.failure_mode;
  const list: Provider[] = [];
  const down = (name: string): Provider => ({ name, run: async () => { throw new Error(`${name}_unavailable (simulated outage)`); } });
  if (s.anthropic_key) list.push(mode === "none" ? { name: "claude", run: (r) => callClaude(s.anthropic_key!, r) } : down("claude"));
  if (s.gemini_key) list.push(mode === "all_down" ? down("gemini") : { name: "gemini", run: (r) => callGemini(s.gemini_key!, r) });
  if (!s.anthropic_key && !s.gemini_key) {
    if (mode !== "none") list.push(down("claude"));
    list.push(mode === "all_down" ? down("offline") : { name: "offline", run: (r) => Promise.resolve(offlineTurn(lead, r.history)) });
  }
  return { list, mode };
}

async function callChain(lead: Lead, history: Message[]): Promise<LLMResult | null> {
  const s = await getSettings();
  const { list } = providers(s, lead);
  const req: LLMRequest = { system: SYSTEM_PROMPT, context: context(lead), history, tools: TOOL_DEFS };
  for (let i = 0; i < list.length; i++) {
    try {
      const r = await list[i].run(req);
      if (i > 0) await logEvent(lead.id, "fallback_used", { from: list[0].name, to: list[i].name });
      await addCost(lead, r.costUsd);
      return r;
    } catch (e) {
      await logEvent(lead.id, "api_failure", { provider: list[i].name, error: String((e as Error).message ?? e).slice(0, 300) });
    }
  }
  return null;
}

async function degraded(lead: Lead) {
  await logEvent(lead.id, "all_models_down", {});
  await escalate(lead, "All model providers failed during the chat");
  const cb = await runTool(lead, "book_callback", { when_iso: new Date(Date.now() + 2 * 3600_000).toISOString(), note: "Model outage" });
  await addMessage({ lead_id: lead.id, role: "tool", content: "", tool_name: "book_callback", tool_call_id: "degraded", tool_result: cb });
  const text = `Sorry, I'm having trouble on my side right now. I've asked a loan officer to reach you and booked a check-in for ${cb.scheduled_for_ist ?? "later today"}.`;
  return addMessage({ lead_id: lead.id, role: "assistant", content: text, model: "system" });
}

export async function runAgent(leadId: string) {
  const produced: Message[] = [];
  let retried = false;
  for (let step = 0; step < 6; step++) {
    const lead = (await getLead(leadId))!;
    const history = await messagesFor(leadId);
    const r = await callChain(lead, history);
    if (!r) { produced.push(await degraded(lead)); break; }

    const allowed = allowedNumbers(history);
    const bad = unsupported(r.text, allowed);

    if (!r.toolCalls.length && bad.length && !retried) {
      retried = true;
      await logEvent(leadId, "guardrail_number", { numbers: bad.map((b) => b.raw), action: "retry", model: r.model });
      await addMessage({ lead_id: leadId, role: "assistant", content: r.text, raw: r.raw, model: r.model, kind: "blocked" });
      await addMessage({ lead_id: leadId, role: "user", kind: "system_note", content: `[compliance check] Your last reply was not sent. It contained figures that no tool returned (${bad.map((b) => b.raw).join(", ")}). Call the right tool, or reply without those figures.` });
      continue;
    }
    let shown = r.text;
    if (bad.length) {
      await logEvent(leadId, "guardrail_number", { numbers: bad.map((b) => b.raw), action: r.toolCalls.length ? "stripped_preamble" : "redacted", model: r.model });
      shown = r.toolCalls.length ? "" : redact(r.text, bad);
    }
    const msg = await addMessage({ lead_id: leadId, role: "assistant", content: shown, tool_calls: r.toolCalls.length ? r.toolCalls : null, raw: r.raw, model: r.model });
    produced.push(msg);
    if (!r.toolCalls.length) break;

    for (const c of r.toolCalls) {
      const result = await runTool(lead, c.name, c.input);
      produced.push(await addMessage({ lead_id: leadId, role: "tool", content: "", tool_call_id: c.id, tool_name: c.name, tool_result: result }));
    }
  }
  const lead = (await getLead(leadId))!;
  const s = await getSettings();
  const pendingCallback = lead.next_followup_at && new Date(lead.next_followup_at).getTime() > Date.now() && lead.followup_count === 0;
  if (!lead.opted_out && lead.stage !== "applied" && lead.stage !== "lost" && !pendingCallback) {
    const delays = s.fast_time ? FOLLOWUP.fastDelaysMinutes : FOLLOWUP.delaysMinutes;
    await patchLead(leadId, { last_agent_at: new Date().toISOString(), next_followup_at: new Date(Date.now() + delays[0] * 60_000).toISOString() });
  } else await patchLead(leadId, { last_agent_at: new Date().toISOString() });
  return produced;
}

export async function handleCustomerMessage(leadId: string, text: string) {
  const lead = await getLead(leadId);
  if (!lead) throw new Error("lead_not_found");
  const objections = tagObjections(text);
  await addMessage({ lead_id: leadId, role: "user", content: text, objections });
  if (lead.opted_out) return { messages: [], note: "opted_out" };
  await patchLead(leadId, { last_customer_at: new Date().toISOString(), followup_count: 0, next_followup_at: null });
  lead.followup_count = 0;
  await advance(lead, "engaged");
  for (const o of objections) await logEvent(leadId, "objection", { tag: o });

  if (OPT_OUT_RE.test(text)) {
    const call = { id: `rule_${crypto.randomUUID().slice(0, 8)}`, name: "opt_out", input: { reason: "Opt-out phrase detected in code" } };
    await addMessage({ lead_id: leadId, role: "assistant", content: "", tool_calls: [call], model: "rule" });
    const res = await optOut(lead, "Opt-out phrase detected in code");
    await addMessage({ lead_id: leadId, role: "tool", content: "", tool_call_id: call.id, tool_name: "opt_out", tool_result: res });
    const bye = await addMessage({ lead_id: leadId, role: "assistant", content: "Understood. I've stopped all messages and calls from us. Take care.", model: "rule" });
    return { messages: [bye] };
  }
  return { messages: await runAgent(leadId) };
}

export async function openingMessage(leadId: string) {
  return runAgent(leadId);
}

export const DISCOUNT_CAP_BPS = PRODUCT.maxDiscountBps;
