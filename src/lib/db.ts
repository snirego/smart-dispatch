import "server-only";
import postgres from "postgres";

declare global { var __sd_sql: ReturnType<typeof postgres> | undefined; var __sd_migrated: Promise<void> | undefined; }

function client() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const local = /localhost|127\.0\.0\.1|\.railway\.internal/.test(url);
  return postgres(url, { max: 5, idle_timeout: 20, ssl: local ? false : "require", onnotice: () => {} });
}

const SCHEMA = /* sql */ `
create table if not exists accounts (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  pw_hash text not null,
  created_at timestamptz not null default now()
);
create table if not exists workspaces (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references accounts(id) on delete cascade,
  crm text not null default 'native',
  crm_config text,
  is_demo boolean not null default false,
  company text not null default 'My company',
  tz text not null default 'America/New_York',
  prefs jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
create index if not exists workspaces_account on workspaces(account_id);
create table if not exists techs (
  id uuid primary key default gen_random_uuid(),
  ws_id uuid not null references workspaces(id) on delete cascade,
  ext_id text,
  name text not null,
  color text not null,
  base jsonb,
  active boolean not null default true,
  phone text,
  removed boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists techs_ext on techs(ws_id, ext_id);
create table if not exists jobs (
  id uuid primary key default gen_random_uuid(),
  ws_id uuid not null references workspaces(id) on delete cascade,
  tech_id uuid references techs(id) on delete set null,
  day text not null,
  start_min int not null,
  end_min int not null,
  win_start int,
  win_end int,
  place jsonb,
  customer text not null,
  phone text,
  email text,
  address text,
  type text not null default 'Job',
  notes text,
  status text not null default 'scheduled',
  source text not null default 'smart-dispatch',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists jobs_ws_day on jobs(ws_id, day);
create table if not exists sub_leads (
  id uuid primary key default gen_random_uuid(),
  ws_id uuid not null references workspaces(id) on delete cascade,
  customer text not null,
  phone text not null,
  email text,
  address text,
  place jsonb,
  type text not null default 'Job',
  duration int,
  notes text,
  reason text,
  status text not null default 'new',
  sent_to text,
  sent_at timestamptz,
  crm_id text,
  created_at timestamptz not null default now()
);
create index if not exists sub_leads_ws on sub_leads(ws_id, created_at desc);
create table if not exists subcontractors (
  id uuid primary key default gen_random_uuid(),
  ws_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  phone text,
  email text,
  created_at timestamptz not null default now()
);

-- A day the office arranged by hand: keep this stop order instead of re-planning it.
create table if not exists day_plans (
  ws_id uuid not null references workspaces(id) on delete cascade,
  tech_id text not null,
  day text not null,
  job_order text[] not null,
  updated_at timestamptz not null default now(),
  primary key (ws_id, tech_id, day)
);

-- The short arrival range texted to a customer the day before (so a later change can be flagged).
create table if not exists notices (
  ws_id uuid not null references workspaces(id) on delete cascade,
  job_id text not null,
  day text not null,
  win_start int not null,
  win_end int not null,
  sent_at timestamptz not null default now(),
  primary key (ws_id, job_id, day)
);

-- A customer whose appointment changed and who still has to be told. Stays until the office marks it done.
create table if not exists customer_updates (
  ws_id uuid not null references workspaces(id) on delete cascade,
  job_id text not null,
  customer text not null,
  phone text,
  tech_name text,
  old_day text, old_start int, old_end int,
  new_day text not null, new_start int not null, new_end int not null,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  primary key (ws_id, job_id)
);

-- One-off maintenance tasks that already ran (see RESET_ROUTES_ONCE).
create table if not exists maintenance_runs (name text primary key, ran_at timestamptz not null default now(), note text);
`;

/**
 * Owner-requested clean slate: when RESET_ROUTES_ONCE is set to a new value, delete every
 * appointment, saved route, arrival text and customer reminder in real (non-demo) accounts,
 * exactly once per value. Technicians, settings and accounts stay.
 */
async function resetRoutesOnce(sql: ReturnType<typeof client>) {
  const tag = process.env.RESET_ROUTES_ONCE?.trim();
  if (!tag) return;
  const name = `reset-routes:${tag}`;
  const claimed = await sql`insert into maintenance_runs (name) values (${name}) on conflict do nothing returning name`;
  if (!claimed.length) return;
  const real = sql`(select id from workspaces where not is_demo)`;
  const jobs = await sql`delete from jobs where ws_id in ${real}`;
  const plans = await sql`delete from day_plans where ws_id in ${real}`;
  const notes = await sql`delete from notices where ws_id in ${real}`;
  const ups = await sql`delete from customer_updates where ws_id in ${real}`;
  const note = `jobs ${jobs.count}, day plans ${plans.count}, arrival texts ${notes.count}, reminders ${ups.count}`;
  await sql`update maintenance_runs set note = ${note} where name = ${name}`;
  console.log(`[maintenance] ${name}: deleted ${note}`);
}

/** Shared connection, schema created on first use (idempotent). */
export async function db() {
  globalThis.__sd_sql ??= client();
  const sql = globalThis.__sd_sql;
  globalThis.__sd_migrated ??= sql.unsafe(SCHEMA).then(() => resetRoutesOnce(sql)).catch((e) => { globalThis.__sd_migrated = undefined; throw e; });
  await globalThis.__sd_migrated;
  return sql;
}
