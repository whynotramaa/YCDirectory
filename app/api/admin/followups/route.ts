import { runFollowups } from "@/lib/followups";
import { guarded } from "@/lib/http";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  return guarded(() => runFollowups({ force: !!body.force }));
}
