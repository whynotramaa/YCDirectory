import { bad, guarded } from "@/lib/http";
import { advance, getLead, logEvent, patchLead } from "@/lib/leads";
import { store, now } from "@/lib/store";
import type { Application } from "@/lib/types";

async function find(token: string) {
  return (await store().list<Application>("applications", { eq: { token } }))[0] ?? null;
}

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const app = await find(token);
  if (!app) return bad("Application not found", 404);
  const lead = await getLead(app.lead_id);
  return guarded(async () => ({ application: app, lead: lead && { name: lead.name, segment: lead.segment, quote: lead.quote, offer: lead.offer } }));
}

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const body = await req.json().catch(() => ({}));
  const app = await find(token);
  if (!app) return bad("Application not found", 404);
  if (!body.consent) return bad("Tick the consent box to submit");
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(String(body.pan ?? "").toUpperCase())) return bad("PAN should look like ABCDE1234F");
  return guarded(async () => {
    if (app.status !== "submitted") {
      await store().update<Application>("applications", app.id, { status: "submitted", submitted_at: now() });
      const lead = (await getLead(app.lead_id))!;
      await advance(lead, "applied");
      await patchLead(lead.id, { next_followup_at: null });
      await logEvent(lead.id, "application_submitted", { amount: app.amount });
    }
    return { submitted: true };
  });
}
