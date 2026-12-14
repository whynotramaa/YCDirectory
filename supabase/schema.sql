create table if not exists leads (
  id uuid primary key,
  name text not null,
  phone text,
  segment text not null,
  stage text not null,
  reached text not null,
  loss_reason text,
  opted_out boolean not null default false,
  needs_human boolean not null default false,
  escalation_reason text,
  profile jsonb not null default '{}',
  offer jsonb,
  quote jsonb,
  followup_count int not null default 0,
  next_followup_at timestamptz,
  last_customer_at timestamptz,
  last_agent_at timestamptz,
  synthetic boolean not null default true,
  scenario text,
  force_failure text,
  cost_usd numeric not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists messages (
  id uuid primary key,
  lead_id uuid not null references leads(id) on delete cascade,
  role text not null,
  content text not null default '',
  kind text,
  tool_calls jsonb,
  tool_call_id text,
  tool_name text,
  tool_result jsonb,
  raw jsonb,
  model text,
  objections jsonb,
  created_at timestamptz not null default now()
);
create index if not exists messages_lead on messages(lead_id, created_at);

create table if not exists events (
  id uuid primary key,
  lead_id uuid references leads(id) on delete cascade,
  type text not null,
  data jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists events_time on events(created_at);

create table if not exists callbacks (
  id uuid primary key,
  lead_id uuid not null references leads(id) on delete cascade,
  scheduled_for timestamptz not null,
  note text,
  status text not null,
  created_at timestamptz not null default now()
);

create table if not exists applications (
  id uuid primary key,
  lead_id uuid not null references leads(id) on delete cascade,
  token text unique not null,
  amount numeric not null,
  tenure_months int not null,
  emi numeric not null,
  status text not null,
  submitted_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists evaluations (
  id uuid primary key,
  run_id text not null,
  lead_id uuid references leads(id) on delete cascade,
  scenario text not null,
  provider text,
  judge jsonb,
  hallucinations jsonb,
  checks jsonb,
  pass boolean,
  created_at timestamptz not null default now()
);

create table if not exists reports (
  id uuid primary key,
  payload jsonb not null,
  recommendation text,
  emailed_to text,
  email_status text,
  created_at timestamptz not null default now()
);

-- BYOK keys live here. The service role key is the only thing that can read this table.
create table if not exists settings (
  id text primary key,
  value jsonb not null,
  created_at timestamptz not null default now()
);

alter table leads enable row level security;
alter table messages enable row level security;
alter table events enable row level security;
alter table callbacks enable row level security;
alter table applications enable row level security;
alter table evaluations enable row level security;
alter table reports enable row level security;
alter table settings enable row level security;
