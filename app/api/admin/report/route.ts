import { guarded } from "@/lib/http";
import { buildAndSendReport } from "@/lib/report";

export const maxDuration = 60;

export async function POST() {
  return guarded(() => buildAndSendReport(24));
}
