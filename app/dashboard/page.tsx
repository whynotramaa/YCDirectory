"use client";
import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { EventLine } from "@/components/chat/Bits";
import { Empty, ago, post, usePoll, useToast } from "@/components/ui";
import { STAGE_LABEL, type EventRow, type Metrics, type ReportRow } from "@/lib/types";

const LABEL: Record<string, string> = {
  rate_too_high: "Rate feels high", competitor: "Competitor offer", discount: "Asked for a discount", fees: "Fees",
  not_now: "Not now", undecided: "Undecided", documents: "Documents", trust: "Trust", credit_score: "Credit score",
  no_response: "No reply after 3 follow-ups", ineligible: "Not eligible", opted_out: "Opted out",
};
const lab = (k: string) => LABEL[k] ?? k.replace(/_/g, " ");
const WINDOWS = [{ h: 24, l: "24h" }, { h: 24 * 7, l: "7 days" }, { h: 24 * 365, l: "All time" }];

function Bars({ items, tone }: { items: { k: string; v: number }[]; tone?: string }) {
  const max = Math.max(1, ...items.map((i) => i.v));
  if (!items.length) return <Empty title="Nothing to show yet" />;
  return (
    <div className={`bars ${tone ?? ""}`}>
      {items.map((i) => <div key={i.k}><span>{lab(i.k)}</span><span className="b"><i style={{ width: `${(i.v / max) * 100}%` }} /></span><span className="v">{i.v}</span></div>)}
    </div>
  );
}

export default function Dashboard() {
  const [hours, setHours] = useState(24 * 365);
  const { data, reload } = usePoll<{ metrics: Metrics; recommendation: string; reports: ReportRow[]; events: EventRow[] }>(`/api/metrics?hours=${hours}`, 5000);
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  const m = data?.metrics;

  async function act(kind: "followups" | "report") {
    setBusy(kind);
    try {
      if (kind === "followups") {
        const r = await post<{ sent: number; dropped: number; checked: number }>("/api/admin/followups", { force: true });
        toast.show({ kind: "ok", title: `${r.sent} follow-up${r.sent === 1 ? "" : "s"} sent`, desc: `${r.checked} open leads checked, ${r.dropped} dropped after 3 tries` });
      } else {
        const r = await post<ReportRow>("/api/admin/report");
        toast.show({ kind: r.email_status === "sent" ? "ok" : "info", title: r.email_status === "sent" ? `Report emailed to ${r.emailed_to}` : "Report saved", desc: r.email_status === "sent" ? undefined : r.email_status === "not_configured" ? "Add a Resend key and recipient on Setup to email it." : `Email ${r.email_status.replace("_", " ")}` });
      }
      reload();
    } catch (e) { toast.show({ kind: "bad", title: "That didn't work", desc: (e as Error).message }); }
    finally { setBusy(null); }
  }

  const top = m?.funnel[0]?.count || 0;
  return (
    <>
      <div className="page-h">
        <div><h1>Dashboard</h1><p>The same numbers the daily email sends, live. Refreshes every five seconds.</p></div>
        <div className="row">
          <div className="seg" role="group" aria-label="Window">{WINDOWS.map((w) => <button key={w.h} aria-pressed={hours === w.h} onClick={() => setHours(w.h)}>{w.l}</button>)}</div>
          <button className="btn sec" onClick={() => act("followups")} disabled={!!busy}>{busy === "followups" ? <span className="spin" /> : <Icon name="alarm" />}Run follow-ups now</button>
          <button className="btn pri" onClick={() => act("report")} disabled={!!busy}>{busy === "report" ? <span className="spin" /> : <Icon name="mail" />}Send report now</button>
        </div>
      </div>

      {!m ? <div className="grid">{[0, 1, 2, 3].map((i) => <div key={i} className="c3 sk" style={{ height: 110 }} />)}</div> : (
        <div className="grid">
          <div className="c12 alert info"><Icon name="bulb" /><div><b>Recommended action</b><span>{data!.recommendation}</span></div></div>
          <div className="c3 stat"><small><Icon name="users" />Leads</small><b>{m.leads}</b><span className="sub">{m.chats} started chatting</span></div>
          <div className="c3 stat"><small><Icon name="file" />Applications submitted</small><b>{m.applied}</b><span className="sub">{m.conversion_pct}% of leads</span></div>
          <div className="c3 stat"><small><Icon name="wallet" />Cost per chat</small><b>${m.cost_per_chat_usd.toFixed(4)}</b><span className="sub">${m.cost_total_usd.toFixed(4)} in total</span></div>
          <div className="c3 stat"><small><Icon name="shield" />Rules enforced</small><b>{m.guardrail_blocks}</b><span className="sub">{m.escalations} escalations · {m.fallbacks} fallbacks · {m.opt_outs} opt-outs</span></div>

          <div className="c7 card">
            <div className="lab"><b>Funnel</b><span>Leads that reached each stage</span></div>
            <div className="body">
              {top ? (
                <div className="funnel">
                  {m.funnel.map((f) => <div key={f.stage}><span>{STAGE_LABEL[f.stage]}</span><span className="b"><i style={{ width: `${(f.count / top) * 100}%` }} /></span><span className="v">{f.count}<small>{Math.round((f.count / top) * 100)}%</small></span></div>)}
                </div>
              ) : <Empty title="No leads yet"><p>Start a chat, or run Simulate leads to fill this in.</p><Link className="btn pri sm" href="/evals">Simulate leads</Link></Empty>}
            </div>
          </div>
          <div className="c5 card">
            <div className="lab"><b>Loss reasons</b><span>Why leads closed without applying</span></div>
            <div className="body"><Bars tone="warn" items={m.loss_reasons.map((l) => ({ k: l.reason, v: l.count }))} /></div>
          </div>
          <div className="c6 card">
            <div className="lab"><b>Top objections</b><span>Tagged on customer messages</span></div>
            <div className="body"><Bars items={m.objections.slice(0, 6).map((o) => ({ k: o.tag, v: o.count }))} /></div>
          </div>
          <div className="c6 card">
            <div className="lab"><b>Live activity</b><span>Across all leads</span></div>
            <div className="body" style={{ maxHeight: 320, overflowY: "auto", paddingTop: 4 }}>
              {data!.events.filter((e) => e.type !== "tool_call").slice(0, 20).map((e) => <EventLine key={e.id} e={e} />)}
              {!data!.events.length && <Empty title="Quiet so far" />}
            </div>
          </div>
          <div className="c12 card">
            <div className="lab"><b>Sent reports</b><span>Daily at 09:00 IST from Vercel cron</span></div>
            {data!.reports.length ? (
              <div className="tbl-wrap" style={{ border: 0, borderRadius: 0 }}>
                <table><thead><tr><th>When</th><th>Recommendation</th><th className="n">Applied</th><th>Email</th></tr></thead>
                  <tbody>{data!.reports.map((r) => <tr key={r.id}><td>{ago(r.created_at)}</td><td>{r.recommendation}</td><td className="n">{r.payload.applied}/{r.payload.leads}</td><td><span className={`badge ${r.email_status === "sent" ? "ok" : r.email_status === "not_configured" ? "" : "bad"}`}>{r.email_status.replace("_", " ")}</span></td></tr>)}</tbody>
                </table>
              </div>
            ) : <div className="body"><Empty title="No reports yet"><p>Press Send report now to make the first one.</p></Empty></div>}
          </div>
        </div>
      )}
      {toast.node}
    </>
  );
}
