import type { Segment } from "./config";

export type Stage = "new" | "engaged" | "qualified" | "offer_made" | "application_started" | "applied" | "lost" | "opted_out";
export const STAGE_ORDER: Stage[] = ["new", "engaged", "qualified", "offer_made", "application_started", "applied"];
export const STAGE_LABEL: Record<Stage, string> = {
  new: "New", engaged: "Engaged", qualified: "Qualified", offer_made: "Offer made",
  application_started: "Applying", applied: "Applied", lost: "Lost", opted_out: "Opted out",
};

export interface Offer {
  max_amount: number;
  offered_rate_pct: number;
  min_tenure_months: number;
  max_tenure_months: number;
  processing_fee_pct: number;
}
export interface Quote {
  amount: number; tenure_months: number; rate_pct: number; emi: number;
  total_interest: number; total_payable: number; processing_fee: number; discount_bps: number;
}

export interface Lead {
  id: string;
  name: string;
  phone?: string | null;
  segment: Segment;
  stage: Stage;
  reached: Stage;
  loss_reason?: string | null;
  opted_out: boolean;
  needs_human: boolean;
  escalation_reason?: string | null;
  profile: { monthly_income?: number; existing_emi?: number; credit_score?: number };
  offer?: Offer | null;
  quote?: Quote | null;
  followup_count: number;
  next_followup_at?: string | null;
  last_customer_at?: string | null;
  last_agent_at?: string | null;
  synthetic: boolean;
  scenario?: string | null;
  force_failure?: FailureMode | null;
  cost_usd: number;
  created_at: string;
}

export interface ToolCall { id: string; name: string; input: Record<string, unknown> }

export interface Message {
  id: string;
  lead_id: string;
  role: "user" | "assistant" | "tool";
  content: string;
  kind?: "chat" | "followup" | "system_note" | "blocked";
  tool_calls?: ToolCall[] | null;
  tool_call_id?: string | null;
  tool_name?: string | null;
  tool_result?: unknown;
  raw?: unknown;
  model?: string | null;
  objections?: string[] | null;
  created_at: string;
}

export interface EventRow {
  id: string;
  lead_id?: string | null;
  type: string;
  data: Record<string, unknown>;
  created_at: string;
}

export interface Callback { id: string; lead_id: string; scheduled_for: string; note: string; status: "scheduled" | "done" | "cancelled"; created_at: string }
export interface Application { id: string; lead_id: string; token: string; amount: number; tenure_months: number; emi: number; status: "started" | "submitted"; created_at: string; submitted_at?: string | null }

export interface Evaluation {
  id: string; run_id: string; lead_id: string; scenario: string; provider: string;
  judge: { overall: number; scores: Record<string, number>; notes: string; by: string };
  hallucinations: { text: string; numbers: string[] }[];
  checks: { name: string; pass: boolean; detail: string }[];
  pass: boolean; created_at: string;
}

export interface ReportRow { id: string; created_at: string; payload: Metrics; recommendation: string; emailed_to?: string | null; email_status: string }

export type FailureMode = "none" | "claude_down" | "all_down";

export interface Settings {
  anthropic_key?: string;
  gemini_key?: string;
  resend_key?: string;
  report_from?: string;
  report_to?: string;
  failure_mode: FailureMode;
  fast_time: boolean;
  passcode_hash?: string;
}

export interface Metrics {
  window_hours: number;
  leads: number;
  funnel: { stage: Stage; count: number }[];
  applied: number;
  conversion_pct: number;
  loss_reasons: { reason: string; count: number }[];
  objections: { tag: string; count: number }[];
  chats: number;
  cost_total_usd: number;
  cost_per_chat_usd: number;
  escalations: number;
  guardrail_blocks: number;
  fallbacks: number;
  followups_sent: number;
  opt_outs: number;
}
