"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { Empty, ago, post, usePoll, useToast } from "@/components/ui";
import type { Evaluation } from "@/lib/types";

type Sc = { id: string; title: string; blurb: string };

export default function Evals() {
  const [scenarios, setScenarios] = useState<Sc[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [running, setRunning] = useState<Record<string, "run" | "done" | "fail">>({});
  const { data, reload } = usePoll<{ evaluations: Evaluation[] }>("/api/evals", 0);
  const toast = useToast();

  useEffect(() => {
    fetch("/api/simulate").then((r) => r.json()).then((j) => { setScenarios(j.scenarios); setPicked(new Set(j.scenarios.map((s: Sc) => s.id))); });
  }, []);

  const busy = Object.values(running).includes("run");
  async function simulate() {
    const runId = crypto.randomUUID().slice(0, 8);
    const ids = [...picked];
    setRunning(Object.fromEntries(ids.map((i) => [i, "run"])));
    const res = await Promise.all(ids.map(async (id) => {
      try { const e = await post<Evaluation>("/api/simulate", { scenario: id, run_id: runId }); setRunning((r) => ({ ...r, [id]: "done" })); reload(); return e; }
      catch (e) { setRunning((r) => ({ ...r, [id]: "fail" })); toast.show({ kind: "bad", title: `${id} failed`, desc: (e as Error).message }); return null; }
    }));
    const passed = res.filter((e) => e?.pass).length;
    toast.show({ kind: passed === ids.length ? "ok" : "info", title: `${passed} of ${ids.length} scenarios passed`, desc: `Run ${runId}` });
  }

  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const evals = data?.evaluations ?? [];
  const title = (id: string) => scenarios.find((s) => s.id === id)?.title ?? id;

  return (
    <>
      <div className="page-h">
        <div><h1>Evals</h1><p>LLM-played customers run through the real agent. A judge model scores each chat, and a separate check traces every figure the agent said back to a tool result.</p></div>
        <button className="btn acc lg" onClick={simulate} disabled={busy || !picked.size}>
          {busy ? <><span className="spin" />Simulating {Object.values(running).filter((x) => x === "run").length} chats</> : <><Icon name="play" />Simulate leads</>}
        </button>
      </div>
      <div className="grid">
        <div className="c12 card">
          <div className="lab"><b>Scenarios</b><span>{picked.size} of {scenarios.length} selected</span></div>
          <div className="body tint" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(260px,1fr))" }}>
            {scenarios.map((s) => (
              <label key={s.id} className="chk" style={{ padding: 12, border: "1px solid var(--line)", borderRadius: 12, background: "var(--bg)" }}>
                <input type="checkbox" checked={picked.has(s.id)} onChange={() => toggle(s.id)} disabled={busy} />
                <span style={{ flex: 1 }}>
                  <span className="row" style={{ justifyContent: "space-between" }}><b style={{ fontWeight: 500 }}>{s.title}</b>
                    {running[s.id] === "run" && <span className="spin" style={{ color: "var(--acc)" }} />}
                    {running[s.id] === "done" && <Icon name="circleCheck" className="i" />}
                    {running[s.id] === "fail" && <Icon name="circleX" className="i" />}
                  </span>
                  <small className="faint" style={{ display: "block", fontSize: 13 }}>{s.blurb}</small>
                </span>
              </label>
            ))}
          </div>
          <div className="note">Without an Anthropic key the customers follow fixed scripts and a heuristic judge scores them. Add a key on Setup for LLM customers and a Claude judge.</div>
        </div>
        <div className="c12">
          {!evals.length ? <div className="card"><Empty title="No runs yet"><p>Press Simulate leads. Each scenario takes a few seconds offline, longer with live models.</p></Empty></div> : (
            <div className="tbl-wrap">
              <table>
                <thead><tr><th>Scenario</th><th>Result</th><th className="n">Judge</th><th>Checks</th><th>Invented figures</th><th>Model</th><th /></tr></thead>
                <tbody>
                  {evals.map((e) => (
                    <tr key={e.id}>
                      <td><b>{title(e.scenario)}</b><div className="faint small">Run {e.run_id} · {ago(e.created_at)}</div></td>
                      <td><span className={`badge ${e.pass ? "ok" : "bad"}`}><span className="d" />{e.pass ? "Pass" : "Fail"}</span></td>
                      <td className="n"><b>{e.judge.overall}</b><span className="faint">/5</span><div className="faint small" title={e.judge.notes}>{e.judge.by}</div></td>
                      <td style={{ minWidth: 260 }}>{e.checks.map((c) => <div key={c.name} className="small row" style={{ gap: 6, flexWrap: "nowrap" }}><Icon name={c.pass ? "check" : "x"} className="i" /><span title={c.detail} style={{ color: c.pass ? "var(--ink2)" : "var(--bad)" }}>{c.name}</span></div>)}</td>
                      <td>{e.hallucinations.length ? <span className="badge bad">{e.hallucinations.flatMap((h) => h.numbers).join(", ")}</span> : <span className="badge ok">None</span>}</td>
                      <td className="small faint">{e.provider}</td>
                      <td><Link className="btn gh sm" href={`/leads/${e.lead_id}`}>Transcript<Icon name="arrowUpRight" /></Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      {toast.node}
    </>
  );
}
