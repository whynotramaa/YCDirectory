import { guarded } from "@/lib/http";
import { store } from "@/lib/store";
import type { Evaluation } from "@/lib/types";

export async function GET() {
  return guarded(async () => ({ evaluations: await store().list<Evaluation>("evaluations", { order: { col: "created_at", asc: false }, limit: 200 }) }));
}
