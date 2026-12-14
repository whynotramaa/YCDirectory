"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Icon } from "@/components/Icon";
import { stageTone } from "@/components/chat/ChatApp";
import { Empty, ago, inr, usePoll } from "@/components/ui";
import { SEGMENT_LABEL } from "@/lib/config";
import { STAGE_LABEL, type Lead } from "@/lib/types";

const FILTERS = [
  { k: "all", l: "All" }, { k: "open", l: "Open" }, { k: "human", l: "Needs a person" }, { k: "applied", l: "Applied" }, { k: "closed", l: "Lost or opted out" },
] as const;

export default function Leads() {
  const { data } = usePoll<{ leads: Lead[] }>("/api/leads", 5000);
  const [f, setF] = useState<(typeof FILTERS)[number]["k"]>("all");
  const [q, setQ] = useState("");
  const router = useRouter();
  const rows = useMemo(() => (data?.leads ?? []).filter((l) => {
    if (q && !l.name.toLowerCase().includes(q.toLowerCase())) return false;
    if (f === "open") return !["applied", "lost", "opted_out"].includes(l.stage);
    if (f === "human") return l.needs_human;
    if (f === "applied") return l.stage === "applied";
    if (f === "closed") return l.stage === "lost" || l.opted_out;
    return true;
  }), [data, f, q]);

  return (
    <>
      <div className="page-h">
        <div><h1>Leads</h1><p>Every lead, its stage and what happens next. Follow-ups pause on their own for opt-outs and leads with a loan officer.</p></div>
        <div className="row">
          <div className="inp" style={{ width: 240 }}><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a lead" aria-label="Find a lead" /></div>
        </div>
      </div>
      <div className="row" style={{ marginBottom: 12 }}>
        <div className="seg" role="group" aria-label="Filter">{FILTERS.map((x) => <button key={x.k} aria-pressed={f === x.k} onClick={() => setF(x.k)}>{x.l}</button>)}</div>
      </div>
      {!data ? <div className="sk" style={{ height: 300 }} /> : rows.length === 0 ? <div className="card"><Empty title="No leads here"><p>Start a chat or simulate leads from the Evals page.</p></Empty></div> : (
        <div className="tbl-wrap">
          <table>
            <thead><tr><th>Lead</th><th>Stage</th><th className="n">Offer</th><th className="n">Quote EMI</th><th>Follow-ups</th><th>Next contact</th><th className="n">Cost</th></tr></thead>
            <tbody>
              {rows.map((l) => (
                <tr key={l.id} className="link" onClick={() => router.push(`/leads/${l.id}`)}>
                  <td><b>{l.name}</b><div className="faint small">{SEGMENT_LABEL[l.segment]}{l.scenario ? ` · ${l.scenario.replace("_", " ")}` : ""} · {ago(l.created_at)}</div></td>
                  <td><div className="row"><span className={`badge ${stageTone(l)}`}>{l.opted_out ? "Opted out" : STAGE_LABEL[l.stage]}</span>{l.needs_human && <span className="badge warn">Person</span>}</div>{l.loss_reason && l.stage === "lost" && <div className="faint small">{l.loss_reason.replace("_", " ")}</div>}</td>
                  <td className="n">{inr(l.offer?.max_amount)}</td>
                  <td className="n">{inr(l.quote?.emi)}</td>
                  <td className="num">{l.followup_count} of 3</td>
                  <td>{l.opted_out ? <span className="faint">Never</span> : l.needs_human ? <span className="faint">Loan officer</span> : l.next_followup_at && !["lost", "applied"].includes(l.stage) ? ago(l.next_followup_at) : <span className="faint">—</span>}</td>
                  <td className="n">${Number(l.cost_usd).toFixed(4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
