"use client";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { Empty, inr, post } from "@/components/ui";
import type { Application, Offer, Quote } from "@/lib/types";

type D = { application: Application; lead: { name: string; quote: Quote | null; offer: Offer | null } };

export default function Apply({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [d, setD] = useState<D | null>(null);
  const [missing, setMissing] = useState(false);
  const [pan, setPan] = useState("");
  const [consent, setConsent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => { fetch(`/api/apply/${token}`).then(async (r) => (r.ok ? setD(await r.json()) : setMissing(true))); }, [token]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { await post(`/api/apply/${token}`, { pan, consent }); setDone(true); }
    catch (x) { setErr((x as Error).message); }
    finally { setBusy(false); }
  }

  if (missing) return <Empty title="Application not found"><Link className="btn pri" href="/">Back to chat</Link></Empty>;
  if (!d) return <div className="sk" style={{ height: 400, maxWidth: 520, margin: "40px auto" }} />;
  const a = d.application;
  const submitted = done || a.status === "submitted";
  return (
    <div className="start">
      <div className="page-h" style={{ paddingBottom: 0 }}><div><h1>{submitted ? "Application submitted" : "Finish your application"}</h1><p>{submitted ? `Thanks, ${d.lead.name.split(" ")[0]}. In a real flow, verification would start now.` : "Mock KYC for the demo. Nothing here is checked against any real system."}</p></div></div>
      <div className="ticket">
        <small>Personal loan · {a.tenure_months} months</small>
        <b>{inr(a.amount)}</b>
        <span className="muted small">EMI {inr(a.emi)}{d.lead.quote ? ` at ${d.lead.quote.rate_pct}% a year` : ""}</span>
      </div>
      {submitted ? (
        <div className="alert ok"><Icon name="circleCheck" /><div><b>All done</b><span>The lead now counts as converted on the dashboard.</span></div></div>
      ) : (
        <form className="card" onSubmit={submit}>
          <div className="lab"><b>Identity</b><span>Step 1 of 1</span></div>
          <div className="body">
            <div className="fld" data-state={err ? "error" : undefined}>
              <label htmlFor="pan">PAN</label>
              <div className={`inp ${err ? "shake" : ""}`}><Icon name="file" /><input id="pan" value={pan} onChange={(e) => setPan(e.target.value.toUpperCase())} placeholder="ABCDE1234F" maxLength={10} spellCheck={false} /></div>
              {err ? <span className="err"><Icon name="alert" className="i" />{err}</span> : <span className="hint">Any well-formed PAN works in the demo.</span>}
            </div>
            <label className="chk"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>I agree to the loan terms and to a credit check.<small className="faint" style={{ display: "block", fontSize: 13 }}>Demo only. No credit bureau is called.</small></span></label>
            <button className="btn acc lg" disabled={busy}>{busy ? <><span className="spin" />Submitting</> : <>Submit application<Icon name="arrowRight" className="i arr" /></>}</button>
          </div>
        </form>
      )}
    </div>
  );
}
