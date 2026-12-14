import { guarded } from "@/lib/http";
import { computeMetrics, ruleRecommendation } from "@/lib/report";
import { store } from "@/lib/store";
import type { EventRow, ReportRow } from "@/lib/types";

export async function GET(req: Request) {
  const hours = Number(new URL(req.url).searchParams.get("hours") ?? 24 * 365);
  return guarded(async () => {
    const metrics = await computeMetrics(hours);
    const reports = await store().list<ReportRow>("reports", { order: { col: "created_at", asc: false }, limit: 5 });
    const events = await store().list<EventRow>("events", { order: { col: "created_at", asc: false }, limit: 40 });
    return { metrics, recommendation: ruleRecommendation(metrics), reports, events };
  });
}
