"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../Icon";
import { Empty, ago, post, useToast } from "../ui";
import { Bubble, EventLine, ToolCard } from "./Bits";
import { SEGMENT_LABEL, SEGMENTS, type Segment } from "@/lib/config";
import { STAGE_LABEL, type Callback, type EventRow, type Lead, type Message } from "@/lib/types";

type View = { lead: Lead; messages: Message[]; events: EventRow[]; callbacks: Callback[] };

export function stageTone(l: Lead) {
  if (l.opted_out) return "bad";
  if (l.stage === "applied") return "ok";
  if (l.stage === "lost") return "bad";
  if (l.needs_human) return "warn";
  return "acc";
}

function Start({ onStarted }: { onStarted: (v: View) => void }) {
  const [name, setName] = useState("");
  const [segment, setSegment] = useState<Segment>("salaried");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [recent, setRecent] = useState<Lead[]>([]);
  useEffect(() => { fetch("/api/leads").then((r) => r.json()).then((j) => setRecent((j.leads ?? []).slice(0, 5))).catch(() => {}); }, []);

  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setErr("Tell us what to call you"); return; }
    setBusy(true); setErr(null);
    try { onStarted(await post<View>("/api/leads", { name, segment })); }
    catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  return (
    <div className="start">
      <div className="page-h" style={{ paddingBottom: 0 }}>
        <div>
          <h1>Find out what you can borrow, in one chat.</h1>
          <p>LoanSaathi checks your eligibility, works out the EMI and helps you apply. Every figure it shows comes from a calculation, never a guess.</p>
        </div>
      </div>
      <form className="card" onSubmit={go}>
        <div className="lab"><b>Start a chat</b><span>Takes about a minute</span></div>
        <div className="body">
          <div className="fld" data-state={err ? "error" : undefined}>
            <label htmlFor="nm">Your name</label>
            <div className={`inp ${err ? "shake" : ""}`}><Icon name="users" /><input id="nm" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Ananya Iyer" autoFocus autoComplete="name" /></div>
            {err && <span className="err"><Icon name="alert" className="i" />{err}</span>}
          </div>
          <div className="fld">
            <span className="lb">You are</span>
            <div className="seg" role="group" aria-label="Segment">
              {SEGMENTS.map((s) => <button key={s} type="button" aria-pressed={segment === s} onClick={() => setSegment(s)}>{SEGMENT_LABEL[s]}</button>)}
            </div>
          </div>
          <button className="btn pri lg" type="submit" disabled={busy}>
            {busy ? <><span className="spin" />Connecting</> : <>Start chatting<Icon name="arrowRight" className="i arr" /></>}
          </button>
        </div>
        <div className="note">Unofficial demo modeled on Bajaj Finserv&apos;s public rates. Leads are synthetic and KYC is a mock.</div>
      </form>
      {recent.length > 0 && (
        <div className="card">
          <div className="lab"><b>Continue a chat</b><span>Returning customers pick up where they left off</span></div>
          <div className="body" style={{ gap: 2, padding: 6 }}>
            {recent.map((l) => (
              <Link key={l.id} href={`/?lead=${l.id}`} className="btn gh" style={{ justifyContent: "space-between", height: 42 }}>
                <span>{l.name} <span className="faint small">· {SEGMENT_LABEL[l.segment]}</span></span>
                <span className="row"><span className={`badge ${stageTone(l)}`}>{l.opted_out ? "Opted out" : STAGE_LABEL[l.stage]}</span><span className="faint small">{ago(l.created_at)}</span></span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function chipsFor(l: Lead) {
  if (l.opted_out) return [];
  if (l.stage === "applied") return ["Thanks!"];
  if (!l.offer) return ["I earn 60k a month, no EMIs", "What interest rate do you charge?", "I'm not sure I need a loan", "HDFC offered me 10.5%"];
  if (!l.quote) return ["3 lakh for 3 years", "5 lakh for 5 years", "Call me tomorrow"];
  return ["Let's apply", "Can you do a lower rate?", "Call me tomorrow", "Stop messaging me"];
}

function Chat({ initial, onNew }: { initial: View; onNew: () => void }) {
  const [v, setV] = useState<View>(initial);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [showTrace, setShowTrace] = useState(true);
  const log = useRef<HTMLDivElement>(null);
  const toast = useToast();
  const id = v.lead.id;

  useEffect(() => {
    const t = setInterval(async () => {
      if (busy) return;
      const r = await fetch(`/api/leads/${id}`, { cache: "no-store" });
      if (r.ok) setV(await r.json());
    }, 4000);
    return () => clearInterval(t);
  }, [id, busy]);

  const visible = useMemo(() => v.messages.filter((m) => m.kind !== "system_note" && m.kind !== "blocked" && (m.role !== "assistant" || m.content)), [v.messages]);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" }); }, [visible.length, busy]);

  async function send(t: string) {
    const msg = t.trim();
    if (!msg || busy) return;
    setText("");
    setBusy(true);
    setV((cur) => ({ ...cur, messages: [...cur.messages, { id: "pending", lead_id: id, role: "user", content: msg, created_at: new Date().toISOString() }] }));
    try { setV(await post<View>(`/api/leads/${id}/messages`, { text: msg })); }
    catch (e) { toast.show({ kind: "bad", title: "Message not sent", desc: (e as Error).message }); }
    finally { setBusy(false); }
  }

  const l = v.lead;
  const trace = [...v.events].reverse();
  return (
    <>
      <div className="page-h" style={{ paddingTop: 22, paddingBottom: 14 }}>
        <div className="row">
          <button className="btn sec sm" onClick={onNew}><Icon name="plus" />New chat</button>
          <Link className="btn gh sm" href={`/leads/${l.id}`}>Lead record<Icon name="arrowUpRight" /></Link>
        </div>
        <label className="sw small"><input type="checkbox" checked={showTrace} onChange={(e) => setShowTrace(e.target.checked)} /><span className="track" />Show agent trace</label>
      </div>
      <div className={`chat-shell ${showTrace ? "" : "solo"}`}>
        <section className="chat" aria-label="Chat">
          <div className="chat-h">
            <div className="who"><b>{l.name}</b><small>{SEGMENT_LABEL[l.segment]} · chatting with LoanSaathi</small></div>
            {l.needs_human && <span className="badge warn"><Icon name="users" className="i" />Loan officer flagged</span>}
            <span className={`badge ${stageTone(l)}`}>{l.opted_out ? "Opted out" : STAGE_LABEL[l.stage]}</span>
          </div>
          <div className="chat-log" ref={log} aria-live="polite">
            {visible.map((m) => (m.role === "tool" ? <ToolCard key={m.id} m={m} /> : <Bubble key={m.id} m={m} />))}
            {busy && <div className="typing" aria-label="LoanSaathi is typing"><i /><i /><i /></div>}
          </div>
          {l.opted_out ? (
            <div className="composer"><div className="alert"><Icon name="lock" /><div><b>You opted out</b><span>We won&apos;t contact you again. Messages you send are kept but not answered.</span></div></div></div>
          ) : (
            <>
              <div className="chips">{chipsFor(l).map((c) => <button key={c} className="chip" onClick={() => send(c)} disabled={busy}>{c}</button>)}</div>
              <form className="composer" onSubmit={(e) => { e.preventDefault(); send(text); }}>
                <div className="inp"><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a message" aria-label="Message" /></div>
                <button className="btn acc ib lg" style={{ width: 44 }} disabled={busy || !text.trim()} aria-label="Send"><Icon name="send" /></button>
              </form>
            </>
          )}
        </section>
        {showTrace && (
          <aside className="trace" aria-label="Agent trace">
            <div className="chat-h"><div className="who"><b>Agent trace</b><small>Tool calls, rules and follow-ups, live</small></div></div>
            <div className="trace-log">
              {trace.length ? trace.map((e) => <EventLine key={e.id} e={e} />) : <Empty title="Nothing yet" />}
            </div>
          </aside>
        )}
      </div>
      {toast.node}
    </>
  );
}

export function ChatApp() {
  const params = useSearchParams();
  const router = useRouter();
  const leadId = params.get("lead");
  const [view, setView] = useState<View | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!leadId) { setView(null); return; }
    if (view?.lead.id === leadId) return;
    fetch(`/api/leads/${leadId}`).then(async (r) => (r.ok ? setView(await r.json()) : setMissing(true)));
  }, [leadId, view?.lead.id]);

  if (!leadId) return <Start onStarted={(v) => { setView(v); router.push(`/?lead=${v.lead.id}`); }} />;
  if (missing) return <Empty title="Chat not found"><p>It may have been cleared when the in-memory store restarted.</p><Link className="btn pri" href="/">Start a new chat</Link></Empty>;
  if (!view) return <div className="stack" style={{ paddingTop: 40 }}><div className="sk" style={{ height: 40 }} /><div className="sk" style={{ height: 420 }} /></div>;
  return <Chat key={view.lead.id} initial={view} onNew={() => router.push("/")} />;
}
