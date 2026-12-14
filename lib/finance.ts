import { FOIR, PRODUCT, RATE_BANDS, RATE_UNKNOWN_SCORE, SEGMENT_RATE_ADJ, type Segment } from "./config";

export function emi(principal: number, annualRatePct: number, months: number) {
  const r = annualRatePct / 12 / 100;
  if (r === 0) return principal / months;
  const f = Math.pow(1 + r, months);
  return (principal * r * f) / (f - 1);
}

export function principalFor(emiAmount: number, annualRatePct: number, months: number) {
  const r = annualRatePct / 12 / 100;
  const f = Math.pow(1 + r, months);
  return (emiAmount * (f - 1)) / (r * f);
}

export function rateFor(segment: Segment, creditScore?: number) {
  const base = creditScore ? RATE_BANDS.find((b) => creditScore >= b.minScore)!.ratePct : RATE_UNKNOWN_SCORE;
  const r = base + SEGMENT_RATE_ADJ[segment];
  return Math.round(Math.min(PRODUCT.rateCeilingPct, Math.max(PRODUCT.rateFloorPct, r)) * 100) / 100;
}

export const foirFor = (income: number) => FOIR.find((f) => income < f.below)!.ratio;

export const round = (n: number, step = 1) => Math.round(n / step) * step;

export function inr(n: number) {
  return "₹" + Math.round(n).toLocaleString("en-IN");
}
