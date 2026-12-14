import { runFollowups } from "@/lib/followups";
import { bad, cronAuthorized, guarded } from "@/lib/http";

export async function GET(req: Request) {
  if (!cronAuthorized(req)) return bad("unauthorized", 401);
  return guarded(() => runFollowups());
}
