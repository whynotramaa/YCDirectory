# LoanSaathi

An AI sales agent for personal loans. It talks to a lead in a web chat, checks eligibility, works out an offer, handles objections and pushes the lead to a submitted application. It follows up on its own when a lead goes quiet and sends management a daily report.

> Unofficial demo. The product is modelled on Bajaj Finserv's public personal loan rates. It is not affiliated with Bajaj Finserv, the leads are synthetic and the KYC link is a mock.

## What's in it

| Page | What it does |
| --- | --- |
| `/` Chat | Start a lead (salaried, self-employed or balance transfer) and talk to the agent. A side panel shows every tool call. |
| `/leads` | Every lead with stage, objections, follow-up count and loss reason. |
| `/leads/[id]` | Full transcript, events, and blocked drafts (replies the number guard stopped). |
| `/dashboard` | Funnel, loss reasons, top objections, cost per chat, recommended action. Same data as the daily email. |
| `/evals` | "Simulate leads" runs LLM-played customers through the agent; a judge scores each chat and a separate check flags made-up numbers. |
| `/setup` | Bring your own keys, report email, outage toggle, demo clock. |
| `/apply/[token]` | The mock KYC / application form a lead lands on. |

## How a turn works

```
customer message
      |
      v
 opt-out regex? ---- yes ---> opt_out tool, all follow-ups stop, done
      |
      no
      v
 Claude (agent) ---- fails ---> Gemini Flash ---- fails ---> escalate + callback + apology
      |
      v
 tool calls  (check_eligibility, calc_emi, book_callback,
              escalate_human, opt_out, get_product_info, start_application)
      |
      v
 number guard: every figure in the reply must come from a tool
 result or from the customer
      |
   clean? -- yes --> send
      |
      no --> retry once with a compliance note --> still bad? redact the figures
```

## Rules enforced in code, not in the prompt

1. **No invented numbers.** `lib/guard.ts` pulls every amount, rate and percentage out of a draft reply and checks it against what tools returned in this chat and what the customer said. Unsupported figures trigger one retry, then get redacted. Blocked drafts are kept and visible on the lead page.
2. **Discount cap.** `calc_emi` accepts a discount up to `maxDiscountBps` (50 bps in `lib/config.ts`). Anything above is refused and the lead is escalated to a human. The model cannot grant it.
3. **Opt-out is instant.** A regex catches "stop", "unsubscribe", "don't message" and similar before the model runs. The lead is marked opted out and the follow-up cron skips it forever.
4. **Contradictions get confirmed.** If income or EMIs drift more than 20% (or ₹5,000) from what the lead said earlier, `check_eligibility` returns `needs_confirmation` instead of an offer.

## Follow-ups

A cron hits `/api/cron/followups`. For each open lead it decides whether a nudge is due (60 min, 1 day, 3 days after the last reply, or 1/2/3 minutes with the demo clock on), skips quiet hours (9 pm to 9 am IST, off with the demo clock), skips opted-out and escalated leads, and drops the lead with loss reason `no_response` after three unanswered nudges. Nudges are templates filled from the stored quote, so they cannot carry an invented figure.

## Setup

```bash
npm install
cp .env.example .env.local   # optional, only for Supabase and CRON_SECRET
npm run dev
```

Open `/setup` and paste keys there. **Model and email keys are BYOK and live only on the Setup page, never in env.**

| Setup field | Used for |
| --- | --- |
| Anthropic key | Agent (`claude-opus-5-5`), judge, simulated customers, report recommendation (`claude-haiku-5-5`) |
| Gemini key | Fallback when Claude fails (`gemini-2.5-flash`) |
| Resend key + to/from | Daily report email |
| Passcode | Optional lock on the Setup page |

With no keys the app runs a rule-based offline agent, so every page and every demo case works without spending anything.

### Env (server only)

| Var | Needed? |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Optional. Without them data lives in memory and resets on restart. Run `supabase/schema.sql` first. |
| `CRON_SECRET` | Recommended on Vercel. Cron routes check `Authorization: Bearer <CRON_SECRET>`. |

### Deploying on Vercel

`vercel.json` schedules follow-ups every 15 minutes and the report at 03:30 UTC (9 am IST). Vercel's Hobby plan only runs crons once a day, so on Hobby the follow-up cron will be throttled; use the "Run follow-ups now" button or upgrade to Pro.

## Demo cases

All seven live on `/evals` and can be run in one click:

| Case | What it checks |
| --- | --- |
| Undecided | Agent narrows to one offer and books a callback instead of pushing. |
| Competitor | Customer quotes a lower rate elsewhere; agent answers with real numbers only. |
| Discount demand | Ask above the cap gets escalated, never granted. |
| Returning customer | Seeded history from days ago; agent picks up where it left off. |
| Contradictory info | Income changes mid-chat; agent confirms before quoting. |
| API failure | Forces Claude down; Gemini takes over, or the lead is escalated if both fail. |
| Opt-out | One message stops everything. |

## Known limits

- Text only.
- Leads are synthetic.
- Rates are static, from `lib/config.ts`.
- Keys saved on `/setup` are stored as plain text in the `settings` table. Fine for a demo, not for production.
- Without Supabase, Vercel's serverless instances do not share memory, so data can look like it vanishes between requests.

## Layout

```
app/            pages and API routes
components/     TopBar, chat UI, generated Rune icons
lib/
  agent.ts      turn loop, provider chain, guard retry
  tools.ts      tool definitions and every rule
  guard.ts      number extraction and checks, objection tags
  llm.ts        Claude and Gemini calls, cost
  offline.ts    rule-based agent when no keys
  followups.ts  cron logic
  report.ts     metrics, email, recommendation
  simulate.ts   scenarios, simulated customers, judge
  store.ts      Supabase or in-memory store
supabase/       schema.sql
```
