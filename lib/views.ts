import { applicationsFor, callbacksFor, eventsFor, getLead, messagesFor } from "./leads";

export async function leadView(id: string) {
  const lead = await getLead(id);
  if (!lead) return null;
  const [messages, events, callbacks, applications] = await Promise.all([messagesFor(id), eventsFor(id), callbacksFor(id), applicationsFor(id)]);
  return { lead, messages: messages.map(({ raw: _raw, ...m }) => m), events, callbacks, applications };
}
