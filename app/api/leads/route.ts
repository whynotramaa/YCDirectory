import { openingMessage } from "@/lib/agent";
import { SEGMENTS, type Segment } from "@/lib/config";
import { bad, guarded } from "@/lib/http";
import { createLead } from "@/lib/leads";
import { store } from "@/lib/store";
import type { Lead } from "@/lib/types";
import { leadView } from "@/lib/views";

export const maxDuration = 60;

export async function GET() {
  return guarded(async () => ({ leads: await store().list<Lead>("leads", { order: { col: "created_at", asc: false }, limit: 300 }) }));
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const name = String(body.name ?? "").trim().slice(0, 60);
  const segment = body.segment as Segment;
  if (!name) return bad("Enter a name");
  if (!SEGMENTS.includes(segment)) return bad("Pick a segment");
  return guarded(async () => {
    const lead = await createLead({ name, segment, phone: body.phone ? String(body.phone).slice(0, 20) : undefined, synthetic: true });
    await openingMessage(lead.id);
    return leadView(lead.id);
  });
}
