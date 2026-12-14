import { NextResponse } from "next/server";

export const ok = (data: unknown, init?: number) => NextResponse.json(data, { status: init ?? 200 });
export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function guarded<T>(fn: () => Promise<T>) {
  try {
    return ok(await fn());
  } catch (e) {
    console.error(e);
    return bad((e as Error).message ?? "server_error", 500);
  }
}

export function cronAuthorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true;
  return req.headers.get("authorization") === `Bearer ${secret}`;
}
