import { bad, guarded } from "@/lib/http";
import { logEvent, patchLead } from "@/lib/leads";
import { leadView } from "@/lib/views";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await leadView(id);
  return v ? guarded(async () => v) : bad("Lead not found", 404);
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  return guarded(async () => {
    if (body.resolve_escalation) {
      await patchLead(id, { needs_human: false });
      await logEvent(id, "escalation_resolved", { by: "loan officer" });
    }
    return leadView(id);
  });
}
