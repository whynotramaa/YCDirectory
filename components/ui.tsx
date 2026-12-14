"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

export type ToastT = { kind: "ok" | "bad" | "info"; title: string; desc?: string };

export function useToast() {
  const [t, setT] = useState<ToastT | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((x: ToastT) => {
    setT(x);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setT(null), 3800);
  }, []);
  const node = t ? (
    <div className={`toast ${t.kind}`} role="status">
      <Icon name={t.kind === "ok" ? "circleCheck" : t.kind === "bad" ? "circleX" : "info"} />
      <div><b>{t.title}</b>{t.desc && <span>{t.desc}</span>}</div>
    </div>
  ) : null;
  return { show, node };
}

export function usePoll<T>(url: string, ms = 5000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await fetch(url, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Request failed");
      setData(j); setError(null);
    } catch (e) { setError((e as Error).message); }
  }, [url]);
  useEffect(() => {
    load();
    if (!ms) return;
    const id = setInterval(load, ms);
    return () => clearInterval(id);
  }, [load, ms]);
  return { data, error, reload: load };
}

export async function post<T = unknown>(url: string, body: unknown = {}, method = "POST"): Promise<T> {
  const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status})`);
  return j as T;
}

export const inr = (n?: number | null) => (n == null ? "—" : "₹" + Math.round(n).toLocaleString("en-IN"));
export const ago = (iso?: string | null) => {
  if (!iso) return "—";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  const f = (v: number, u: string) => `${Math.round(Math.abs(v))}${u}`;
  if (Math.abs(s) < 60) return s < 0 ? "in <1m" : "just now";
  const [v, u] = Math.abs(s) < 3600 ? [s / 60, "m"] : Math.abs(s) < 86400 ? [s / 3600, "h"] : [s / 86400, "d"];
  return s < 0 ? `in ${f(v, u)}` : `${f(v, u)} ago`;
};

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="empty">
      <svg viewBox="0 0 120 80" width="120" height="80" aria-hidden="true">
        <rect x="8" y="22" width="40" height="36" rx="9" fill="var(--bg)" stroke="var(--line2)" strokeWidth="1.5" />
        <rect x="72" y="22" width="40" height="36" rx="9" fill="var(--bg)" stroke="var(--line2)" strokeWidth="1.5" />
        <path className="ln" d="M48 40h24" />
        <circle cx="28" cy="40" r="6" fill="var(--acc-soft)" stroke="var(--acc)" strokeWidth="1.5" />
        <path d="M88 40h8" stroke="var(--ink3)" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      <b>{title}</b>
      {children}
    </div>
  );
}
