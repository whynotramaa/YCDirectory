import { bad, guarded } from "@/lib/http";
import { runScenario, SCENARIOS } from "@/lib/simulate";

export const maxDuration = 300;

export async function GET() {
  return guarded(async () => ({ scenarios: SCENARIOS.map(({ id, title, blurb }) => ({ id, title, blurb })) }));
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  if (!SCENARIOS.some((s) => s.id === body.scenario)) return bad("Unknown scenario");
  return guarded(() => runScenario(body.scenario, String(body.run_id ?? crypto.randomUUID())));
}
