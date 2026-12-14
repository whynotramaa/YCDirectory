import { bad, cronAuthorized, guarded } from "@/lib/http";
import { buildAndSendReport } from "@/lib/report";

export const maxDuration = 60;

export async function GET(req: Request) {
  if (!cronAuthorized(req)) return bad("unauthorized", 401);
  return guarded(() => buildAndSendReport(24));
}
