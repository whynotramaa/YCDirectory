// Modeled on Bajaj Finserv's publicly listed personal loan terms. Approximate, static, unofficial.
export const PRODUCT = {
  name: "Personal Loan",
  lender: "Bajaj Finserv (modeled, unofficial demo)",
  minAmount: 40_000,
  maxAmount: 40_00_000,
  minTenureMonths: 12,
  maxTenureMonths: 84,
  rateFloorPct: 10,
  rateCeilingPct: 31,
  processingFeePct: 2.5,
  balanceTransferFeePct: 1.5,
  minMonthlyIncome: { salaried: 25_000, self_employed: 30_000, balance_transfer: 25_000 },
  maxDiscountBps: 50,
};

export const RATE_BANDS = [
  { minScore: 780, ratePct: 10.99 },
  { minScore: 750, ratePct: 12.49 },
  { minScore: 700, ratePct: 14.49 },
  { minScore: 0, ratePct: 18.0 },
];
export const RATE_UNKNOWN_SCORE = 13.99;
export const SEGMENT_RATE_ADJ = { salaried: 0, self_employed: 1.5, balance_transfer: -0.5 };

export const FOIR = [
  { below: 50_000, ratio: 0.5 },
  { below: 1_00_000, ratio: 0.55 },
  { below: Infinity, ratio: 0.6 },
];

export const MODELS = {
  agent: "claude-opus-5-5",
  helper: "claude-haiku-5-5",
  fallback: "gemini-2.5-flash",
};

// USD per 1M tokens [input, output]
export const PRICING: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-haiku-5-5": [0.1, 0.5],
  "gemini-2.5-flash": [0.3, 2.5],
  offline: [0, 0],
};

export const FOLLOWUP = {
  maxTries: 3,
  delaysMinutes: [60, 24 * 60, 72 * 60],
  fastDelaysMinutes: [1, 2, 3],
  quietStartHourIST: 21,
  quietEndHourIST: 9,
};

export const SEGMENTS = ["salaried", "self_employed", "balance_transfer"] as const;
export type Segment = (typeof SEGMENTS)[number];
export const SEGMENT_LABEL: Record<Segment, string> = {
  salaried: "Salaried",
  self_employed: "Self-employed",
  balance_transfer: "Balance transfer",
};
