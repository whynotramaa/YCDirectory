import type { Message } from "./types";

export interface Found { raw: string; value: number }

const NUM = /(₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)\s*(lakhs?|lacs?|l\b|k\b|cr|crores?|%|percent)?/gi;

export function extractNumbers(text: string): Found[] {
  const out: Found[] = [];
  for (const m of text.matchAll(NUM)) {
    const [raw, cur, digits, unitRaw] = m;
    let value = Number(digits.replace(/,/g, ""));
    if (isNaN(value)) continue;
    const unit = (unitRaw ?? "").toLowerCase();
    if (/^(lakh|lac|l$)/.test(unit)) value *= 1e5;
    else if (unit === "k") value *= 1e3;
    else if (/^(cr|crore)/.test(unit)) value *= 1e7;
    const small = !cur && !unit && value <= 10 && Number.isInteger(value);
    if (small) continue;
    out.push({ raw: raw.trim(), value });
  }
  return out;
}

function collect(v: unknown, into: number[]) {
  if (typeof v === "number") into.push(v);
  else if (typeof v === "string") extractNumbers(v).forEach((f) => into.push(f.value));
  else if (Array.isArray(v)) v.forEach((x) => collect(x, into));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => collect(x, into));
}

export function allowedNumbers(history: Message[]) {
  const nums: number[] = [];
  for (const m of history) {
    if (m.role === "tool") collect(m.tool_result, nums);
    if (m.role === "user" && m.kind !== "system_note") collect(m.content, nums);
  }
  return nums;
}

const close = (a: number, b: number) => a === b || Math.abs(a - b) <= Math.max(0.011, Math.abs(b) * 0.015);

export function unsupported(text: string, allowed: number[]) {
  return extractNumbers(text).filter((f) => !allowed.some((a) => close(f.value, a) || close(f.value, a / 12) || close(f.value * 12, a)));
}

export function redact(text: string, bad: Found[]) {
  const sentences = text.split(/(?<=[.!?\n])\s+/);
  const keep = sentences.filter((s) => !bad.some((b) => s.includes(b.raw)));
  const cut = keep.join(" ").trim();
  return (cut ? cut + " " : "") + "Let me run the exact numbers for you so you get figures you can rely on.";
}

const OBJECTIONS: [string, RegExp][] = [
  ["rate_too_high", /(rate|interest).{0,30}(high|more|expensive|too much|kam|lower)|too expensive|mehenga|costly/i],
  ["competitor", /\b(hdfc|icici|sbi|axis|kotak|idfc|tata capital|moneyview|kreditbee|navi|paysense|other bank|another bank|competitor)\b/i],
  ["discount", /discount|lower (the )?rate|reduce|best price|negotiat|\bkam karo\b|waive/i],
  ["fees", /processing fee|charges|hidden|fee\b/i],
  ["not_now", /not now|later|next month|abhi nahi|think about|busy|some other time/i],
  ["undecided", /not sure|confused|don'?t know|undecided|do i (really )?need|soch/i],
  ["documents", /document|paperwork|kyc|salary slip|itr|bank statement/i],
  ["trust", /scam|fraud|is (this|it) (safe|genuine|real)|trust/i],
  ["credit_score", /cibil|credit score/i],
];

export const tagObjections = (text: string) => OBJECTIONS.filter(([, re]) => re.test(text)).map(([t]) => t);

export const OPT_OUT_RE = /\b(stop|unsubscribe|opt ?out|don'?t (contact|call|message|text) me|do not (contact|call|message)|leave me alone|band karo|mat karo (call|message)|not interested,? stop)\b/i;
