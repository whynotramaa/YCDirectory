"use client";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { post, useToast } from "@/components/ui";

type S = { anthropic: string | null; gemini: string | null; resend: string | null; report_from: string | null; report_to: string | null; failure_mode: string; fast_time: boolean; locked: boolean; storage: string; mode: string };

function KeyField({ id, label, hint, saved, value, onChange, placeholder }: { id: string; label: string; hint: string; saved: string | null; value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="fld">
      <label htmlFor={id}>{label}</label>
      <div className="inp"><Icon name="lock" /><input id={id} type="password" autoComplete="off" spellCheck={false} value={value} onChange={(e) => onChange(e.target.value)} placeholder={saved ? `Saved: ${saved}` : placeholder} />{saved && <span className="badge ok">Saved</span>}</div>
      <span className="hint">{hint}</span>
    </div>
  );
}

const MODES = [
  { k: "none", l: "Normal", d: "Claude answers, Gemini Flash steps in if it fails." },
  { k: "claude_down", l: "Claude down", d: "Every Claude call fails, so the fallback has to carry the chat." },
  { k: "all_down", l: "Everything down", d: "All models fail. The agent hands off to a person and books a callback." },
];

export default function Setup() {
  const [s, setS] = useState<S | null>(null);
  const [f, setF] = useState({ anthropic_key: "", gemini_key: "", resend_key: "", report_from: "", report_to: "", passcode: "", new_passcode: "" });
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => { fetch("/api/settings").then((r) => r.json()).then((j: S) => { setS(j); setF((x) => ({ ...x, report_from: j.report_from ?? "", report_to: j.report_to ?? "" })); }); }, []);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  async function save(patch: Record<string, unknown>, msg: string) {
    setBusy(true);
    try { setS(await post<S>("/api/settings", { ...patch, passcode: f.passcode })); toast.show({ kind: "ok", title: msg }); setF((x) => ({ ...x, anthropic_key: "", gemini_key: "", resend_key: "", new_passcode: "" })); }
    catch (e) { toast.show({ kind: "bad", title: "Not saved", desc: (e as Error).message }); }
    finally { setBusy(false); }
  }

  function saveKeys(e: React.FormEvent) {
    e.preventDefault();
    const patch: Record<string, string> = { report_from: f.report_from, report_to: f.report_to };
    for (const k of ["anthropic_key", "gemini_key", "resend_key"] as const) if (f[k]) patch[k] = f[k];
    if (f.new_passcode) patch.new_passcode = f.new_passcode;
    save(patch, "Keys saved");
  }

  if (!s) return <div className="sk" style={{ height: 500, marginTop: 40 }} />;
  const step = s.anthropic ? (s.resend ? 3 : 2) : 1;
  return (
    <>
      <div className="page-h">
        <div><h1>Setup</h1><p>Bring your own keys. They are stored server-side, never shown again in full and never sent to the browser.</p></div>
        <div className="steps" style={{ width: 360 }}>
          <div className={`s ${step > 1 ? "done" : "on"}`}><i>1</i>Models</div><div className={`bar ${step > 1 ? "done" : ""}`} />
          <div className={`s ${step > 2 ? "done" : step === 2 ? "on" : ""}`}><i>2</i>Email</div><div className={`bar ${step > 2 ? "done" : ""}`} />
          <div className={`s ${step === 3 ? "on" : ""}`}><i>3</i>Test</div>
        </div>
      </div>
      <div className="grid">
        <div className="c12">
          {s.mode === "offline"
            ? <div className="alert warn"><Icon name="info" /><div><b>Running offline</b><span>With no model key, a rule-based agent with the same tools and rules stands in, so every screen works. Add a Claude key for the real agent.</span></div></div>
            : <div className="alert ok"><Icon name="circleCheck" /><div><b>Live models on</b><span>Claude runs the agent{s.gemini ? ", Gemini Flash is the fallback" : ". Add a Gemini key to get a fallback model"}.</span></div></div>}
        </div>
        {s.storage === "memory" && <div className="c12 alert info"><Icon name="info" /><div><b>In-memory storage</b><span>Data resets when the server restarts. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY and run supabase/schema.sql to keep it.</span></div></div>}

        <form className="c7 card" onSubmit={saveKeys}>
          <div className="lab"><b>Keys</b><span>Leave a field empty to keep what is saved</span></div>
          <div className="body">
            <KeyField id="ak" label="Anthropic API key" hint="Runs the agent, the simulated customers, the judge and the report's recommendation." saved={s.anthropic} value={f.anthropic_key} onChange={set("anthropic_key")} placeholder="sk-ant-…" />
            <KeyField id="gk" label="Gemini API key" hint="Fallback model (Gemini Flash) when Claude fails." saved={s.gemini} value={f.gemini_key} onChange={set("gemini_key")} placeholder="AIza…" />
            <KeyField id="rk" label="Resend API key" hint="Sends the daily report email." saved={s.resend} value={f.resend_key} onChange={set("resend_key")} placeholder="re_…" />
            <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
              <div className="fld" style={{ flex: 1 }}><label htmlFor="rt">Report goes to</label><div className="inp"><Icon name="mail" /><input id="rt" value={f.report_to} onChange={(e) => set("report_to")(e.target.value)} placeholder="head-of-sales@company.com" /></div><span className="hint">Comma-separate several addresses.</span></div>
              <div className="fld" style={{ flex: 1 }}><label htmlFor="rf">Sent from</label><div className="inp"><input id="rf" value={f.report_from} onChange={(e) => set("report_from")(e.target.value)} placeholder="LoanSaathi <reports@yourdomain.com>" /></div><span className="hint">A verified Resend sender.</span></div>
            </div>
            <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
              {s.locked && <div className="fld" style={{ flex: 1 }}><label htmlFor="pc">Passcode</label><div className="inp"><input id="pc" type="password" value={f.passcode} onChange={(e) => set("passcode")(e.target.value)} /></div><span className="hint">Needed to change keys.</span></div>}
              <div className="fld" style={{ flex: 1 }}><label htmlFor="np">{s.locked ? "New passcode" : "Set a passcode"}</label><div className="inp"><input id="np" type="password" value={f.new_passcode} onChange={(e) => set("new_passcode")(e.target.value)} placeholder="At least 4 characters" /></div><span className="hint">Stops anyone with the link from swapping your keys.</span></div>
            </div>
            <button className="btn pri" type="submit" disabled={busy} style={{ justifySelf: "start" }}>{busy ? <span className="spin" /> : <Icon name="check" />}Save keys</button>
          </div>
        </form>

        <div className="c5 stack">
          <div className="card">
            <div className="lab"><b>API failure toggle</b><span>For the outage demo</span></div>
            <div className="body">
              {MODES.map((m) => (
                <label key={m.k} className="chk" style={{ padding: 12, border: `1px solid ${s.failure_mode === m.k ? "var(--acc-line)" : "var(--line)"}`, background: s.failure_mode === m.k ? "var(--acc-soft)" : "var(--bg)", borderRadius: 12 }}>
                  <input type="radio" name="fm" checked={s.failure_mode === m.k} onChange={() => save({ failure_mode: m.k }, `Failure mode: ${m.l}`)} />
                  <span><b style={{ fontWeight: 500 }}>{m.l}</b><small className="faint" style={{ display: "block", fontSize: 13 }}>{m.d}</small></span>
                </label>
              ))}
            </div>
          </div>
          <div className="card">
            <div className="lab"><b>Follow-up clock</b></div>
            <div className="body">
              <label className="sw"><input type="checkbox" checked={s.fast_time} onChange={(e) => save({ fast_time: e.target.checked }, e.target.checked ? "Demo clock: minutes" : "Real clock: hours and days")} /><span className="track" />Demo clock</label>
              <span className="small faint">On: follow-ups after 1, 2 and 3 minutes, no quiet hours. Off: after 1 hour, 1 day and 3 days, never between 9pm and 9am IST.</span>
            </div>
          </div>
        </div>
      </div>
      {toast.node}
    </>
  );
}
