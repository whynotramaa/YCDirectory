import { bad, guarded } from "@/lib/http";
import { getSettings, hashPasscode, publicSettings, saveSettings } from "@/lib/settings";
import type { FailureMode, Settings } from "@/lib/types";

export async function GET() {
  return guarded(publicSettings);
}

const MODES: FailureMode[] = ["none", "claude_down", "all_down"];

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const cur = await getSettings();
  const keysTouched = ["anthropic_key", "gemini_key", "resend_key", "report_from", "report_to", "new_passcode"].some((k) => k in body);
  if (keysTouched && cur.passcode_hash && hashPasscode(String(body.passcode ?? "")) !== cur.passcode_hash)
    return bad("Wrong passcode", 403);

  const patch: Partial<Settings> = {};
  for (const k of ["anthropic_key", "gemini_key", "resend_key", "report_from", "report_to"] as const)
    if (typeof body[k] === "string") patch[k] = body[k].trim();
  if (MODES.includes(body.failure_mode)) patch.failure_mode = body.failure_mode;
  if (typeof body.fast_time === "boolean") patch.fast_time = body.fast_time;
  if (typeof body.new_passcode === "string" && body.new_passcode.length >= 4) patch.passcode_hash = hashPasscode(body.new_passcode);
  if (patch.anthropic_key && !patch.anthropic_key.startsWith("sk-ant-")) return bad("That doesn't look like an Anthropic key (sk-ant-…)");
  return guarded(async () => {
    await saveSettings(patch);
    return publicSettings();
  });
}
