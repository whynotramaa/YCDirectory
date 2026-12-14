import { createHash } from "node:crypto";
import { store, now } from "./store";
import type { Settings } from "./types";

const DEFAULTS: Settings = { failure_mode: "none", fast_time: true };

export async function getSettings(): Promise<Settings> {
  const row = await store().get<{ id: string; value: Settings }>("settings", "main");
  return { ...DEFAULTS, ...(row?.value ?? {}) };
}

export async function saveSettings(patch: Partial<Settings>) {
  const cur = await getSettings();
  const next = { ...cur, ...patch };
  for (const k of Object.keys(next) as (keyof Settings)[]) if (next[k] === "") delete next[k];
  await store().upsert("settings", { id: "main", value: next, created_at: now() });
  return next;
}

const mask = (k?: string) => (k ? `${k.slice(0, 6)}••••${k.slice(-4)}` : null);

export async function publicSettings() {
  const s = await getSettings();
  return {
    anthropic: mask(s.anthropic_key),
    gemini: mask(s.gemini_key),
    resend: mask(s.resend_key),
    report_from: s.report_from ?? null,
    report_to: s.report_to ?? null,
    failure_mode: s.failure_mode,
    fast_time: s.fast_time,
    locked: !!s.passcode_hash,
    storage: store().kind,
    mode: s.anthropic_key || s.gemini_key ? "live" : "offline",
  };
}

export const hashPasscode = (p: string) => createHash("sha256").update(`loansaathi:${p}`).digest("hex");
