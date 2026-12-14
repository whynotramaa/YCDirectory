"use client";
import Link from "next/link";
import { use, useState } from "react";
import { Icon } from "@/components/Icon";
import { Bubble, EventLine, ToolCard } from "@/components/chat/Bits";
import { stageTone } from "@/components/chat/ChatApp";
import { Empty, ago, inr, post, usePoll } from "@/components/ui";
import { SEGMENT_LABEL } from "@/lib/config";
import { STAGE_LABEL, type Callback, type EventRow, type Lead, type Message } from "@/lib/types";

type View = { lead: Lead; messages: Message[]; events: EventRow[]; callbacks: Callback[] };

export default function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error, reload } = usePoll<View>(`/api/leads/${id}`, 4000);
  const [showHidden, setShowHidden] = useState(false);
  if (error) return <Empty title="Lead not found"><Link className="btn pri" href="/leads">Back to leads</Link></Empty>;
  if (!data) return <div className="sk" style={{ height: 400, marginTop: 40 }} />;
  const l = data.lead;
  const msgs = data.messages.filter((m) => showHidden || (m.kind !== "system_note" && m.kind !== "blocked"));
  const resolve = async () => { await post(`/api/leads/${id}`, { resolve_escalation: true }, "PATCH"); reload(); };

  return (
    <>
      <div className="page-h">
        <div>
          <Link href="/leads" className="btn gh sm" style={{ marginLeft: -11, marginBottom: 8 }}><span style={{ display: "inline-flex", transform: "scaleX(-1)" }}><Icon name="arrowRight" /></span>All leads</Link>
          <h1>{l.name}</h1>
          <div className="row"><span className={`badge ${stageTone(l)}`}>{l.opted_out ? "Opted out" : STAGE_LABEL[l.stage]}</span><span className="badge line">{SEGMENT_LABEL[l.segment]}</span>{l.scenario && <span className="badge acc">Simulated: {l.scenario.replace("_", " ")}</span>}</div>
        </div>
        <div className="row">
          <label className="sw small"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /><span className="track" />Show blocked drafts</label>
          {!l.opted_out && <Link className="btn pri" href={`/?lead=${l.id}`}><Icon name="chat" />Open chat</Link>}
        </div>
      </div>
      <div className="grid">
        {l.needs_human && (
          <div className="c12 alert warn"><Icon name="users" /><div style={{ flex: 1 }}><b>Needs a loan officer</b><span>{l.escalation_reason}</span></div><button className="btn sec sm" onClick={resolve}>Mark handled</button></div>
        )}
        <div className="c3 stat"><small>Eligible up to</small><b>{inr(l.offer?.max_amount)}</b><span className="sub">{l.offer ? `${l.offer.offered_rate_pct}% offered` : "Not checked yet"}</span></div>
        <div className="c3 stat"><small>Quoted EMI</small><b>{inr(l.quote?.emi)}</b><span className="sub">{l.quote ? `${inr(l.quote.amount)} · ${l.quote.tenure_months} months` : "No quote yet"}</span></div>
        <div className="c3 stat"><small>Follow-ups</small><b>{l.followup_count} of 3</b><span className="sub">{l.opted_out ? "Stopped: opted out" : l.next_followup_at ? `Next ${ago(l.next_followup_at)}` : "None scheduled"}</span></div>
        <div className="c3 stat"><small>Model cost</small><b>${Number(l.cost_usd).toFixed(4)}</b><span className="sub">{data.messages.filter((m) => m.role === "user").length} customer messages</span></div>
        <div className="c7 card">
          <div className="lab"><b>Transcript</b><span>{msgs.length} entries</span></div>
          <div className="chat-log" style={{ maxHeight: 640, borderRadius: "0 0 13px 13px" }}>
            {msgs.map((m) => m.role === "tool" ? <ToolCard key={m.id} m={m} />
              : m.kind === "system_note" ? <div key={m.id} className="alert bad"><Icon name="shield" /><div><b>Compliance check</b><span>{m.content}</span></div></div>
              : m.kind === "blocked" ? <div key={m.id} className="msg agent" style={{ opacity: .55, textDecoration: "line-through" }}>{m.content}</div>
              : m.content ? <Bubble key={m.id} m={m} /> : null)}
            {!msgs.length && <Empty title="No messages yet" />}
          </div>
        </div>
        <div className="c5 card">
          <div className="lab"><b>Events</b><span>Newest first</span></div>
          <div className="body" style={{ maxHeight: 640, overflowY: "auto", paddingTop: 4 }}>
            {[...data.events].reverse().map((e) => <EventLine key={e.id} e={e} />)}
          </div>
        </div>
      </div>
    </>
  );
}
