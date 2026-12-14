import { handleCustomerMessage } from "@/lib/agent";
import { bad, guarded } from "@/lib/http";
import { leadView } from "@/lib/views";

export const maxDuration = 120;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const text = String(body.text ?? "").trim().slice(0, 2000);
  if (!text) return bad("Type a message");
  return guarded(async () => {
    await handleCustomerMessage(id, text);
    return leadView(id);
  });
}
