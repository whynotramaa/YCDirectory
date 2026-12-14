import { store, uid, now } from "./store";
import { STAGE_ORDER, type Application, type Callback, type EventRow, type Lead, type Message, type Stage } from "./types";
import type { Segment } from "./config";

export async function createLead(input: { name: string; segment: Segment; phone?: string; synthetic?: boolean; scenario?: string; created_at?: string }) {
  const lead: Lead = {
    id: uid(), name: input.name, phone: input.phone ?? null, segment: input.segment,
    stage: "new", reached: "new", opted_out: false, needs_human: false, profile: {},
    followup_count: 0, synthetic: input.synthetic ?? true, scenario: input.scenario ?? null,
    cost_usd: 0, created_at: input.created_at ?? now(),
  };
  await store().insert("leads", lead as unknown as Lead);
  await logEvent(lead.id, "lead_created", { segment: lead.segment, scenario: lead.scenario });
  return lead;
}

export const getLead = (id: string) => store().get<Lead>("leads", id) as Promise<Lead | null>;

export async function patchLead(id: string, patch: Partial<Lead>) {
  return (await store().update<Lead>("leads", id, patch)) as Lead | null;
}

export async function advance(lead: Lead, stage: Stage) {
  if (lead.opted_out || lead.stage === "applied") return lead;
  const reached = STAGE_ORDER.indexOf(stage) > STAGE_ORDER.indexOf(lead.reached) ? stage : lead.reached;
  const stageNow = STAGE_ORDER.indexOf(stage) >= STAGE_ORDER.indexOf(lead.stage as Stage) || lead.stage === "lost" ? stage : lead.stage;
  Object.assign(lead, { stage: stageNow, reached, loss_reason: stageNow === "lost" ? lead.loss_reason : null });
  await patchLead(lead.id, { stage: lead.stage, reached, loss_reason: lead.loss_reason ?? null });
  return lead;
}

export async function addMessage(m: Omit<Message, "id" | "created_at"> & { created_at?: string }) {
  const row: Message = { id: uid(), created_at: m.created_at ?? now(), kind: "chat", ...m } as Message;
  await store().insert("messages", row as Message);
  return row;
}

export const messagesFor = (leadId: string) =>
  store().list<Message>("messages", { eq: { lead_id: leadId } }) as Promise<Message[]>;

export async function logEvent(leadId: string | null, type: string, data: Record<string, unknown> = {}) {
  const row: EventRow = { id: uid(), lead_id: leadId, type, data, created_at: now() };
  await store().insert("events", row as EventRow);
  return row;
}

export const eventsFor = (leadId: string) =>
  store().list<EventRow>("events", { eq: { lead_id: leadId } }) as Promise<EventRow[]>;

export const callbacksFor = (leadId: string) =>
  store().list<Callback>("callbacks", { eq: { lead_id: leadId } }) as Promise<Callback[]>;

export const applicationsFor = (leadId: string) =>
  store().list<Application>("applications", { eq: { lead_id: leadId } }) as Promise<Application[]>;

export async function addCost(lead: Lead, usd: number) {
  if (!usd) return;
  lead.cost_usd = Number(lead.cost_usd) + usd;
  await patchLead(lead.id, { cost_usd: lead.cost_usd });
}
