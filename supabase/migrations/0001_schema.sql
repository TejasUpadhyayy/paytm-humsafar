-- Paytm Humsafar: core schema. Money is always bigint paise. Timestamps are timestamptz.
-- Run in order: 0001_schema.sql, 0002_security.sql, 0003_more_languages.sql, then seed/demo_seed.sql.

begin;

create table public.users (
  id text primary key,
  name text not null,
  email text not null unique check (email = lower(email)),
  phone text,
  password_hash text,
  language text not null default 'en' check (language in ('en', 'hi', 'hinglish')),
  auth_user_id uuid unique references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
comment on column public.users.password_hash is 'Demo mode only. Supabase Auth owns real credentials.';

create table public.businesses (
  id text primary key,
  name text not null,
  location text not null,
  industry text not null,
  founded_year integer not null check (founded_year between 1900 and 2100),
  timezone text not null default 'Asia/Kolkata',
  opening_balance_paise bigint not null check (opening_balance_paise >= 0),
  balance_paise bigint not null check (balance_paise >= 0),
  records_from date not null,
  reserve_floor_paise bigint not null default 0 check (reserve_floor_paise >= 0),
  clock_offset_seconds bigint not null default 0,
  is_synthetic boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.employees (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  user_id text references public.users (id) on delete set null,
  name text not null,
  role_title text not null,
  phone text,
  monthly_salary_paise bigint not null check (monthly_salary_paise >= 0),
  joined_on date not null,
  can_be_delegate boolean not null default false,
  status text not null default 'active' check (status in ('active', 'left'))
);
create index employees_business_idx on public.employees (business_id);

create table public.memberships (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  user_id text not null references public.users (id) on delete cascade,
  role text not null check (role in ('owner', 'employee', 'presenter')),
  employee_id text references public.employees (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (business_id, user_id, role),
  check ((role = 'employee') = (employee_id is not null))
);
create index memberships_user_idx on public.memberships (user_id);

create table public.suppliers (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  name text not null,
  category text not null,
  aliases jsonb not null default '[]',
  upi_id text,
  is_critical boolean not null default false,
  terms_days integer not null default 0 check (terms_days >= 0),
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now()
);
create index suppliers_business_idx on public.suppliers (business_id);

create table public.customers (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  name text not null,
  kind text not null,
  phone text,
  credit_limit_paise bigint not null default 0 check (credit_limit_paise >= 0),
  created_at timestamptz not null default now()
);
create index customers_business_idx on public.customers (business_id);

create table public.obligations (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  kind text not null check (kind in ('supplier_payment', 'payroll', 'rent', 'utility', 'expense')),
  supplier_id text references public.suppliers (id) on delete set null,
  employee_id text references public.employees (id) on delete set null,
  title text not null,
  amount_paise bigint not null check (amount_paise > 0),
  due_on date not null,
  status text not null default 'open'
    check (status in ('open', 'awaiting_approval', 'scheduled', 'paid', 'cancelled')),
  source text not null check (source in ('invoice', 'predicted')),
  pattern_id text,
  is_critical boolean not null default false,
  invoice_number text,
  transaction_id text,
  scheduled_by text references public.users (id) on delete set null,
  scheduled_for date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'scheduled' or (scheduled_by is not null and scheduled_for is not null))
);
create index obligations_due_idx on public.obligations (business_id, status, due_on);
create index obligations_supplier_idx on public.obligations (supplier_id);

create table public.receivables (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  customer_id text not null references public.customers (id) on delete cascade,
  amount_paise bigint not null check (amount_paise > 0),
  issued_on date not null,
  due_on date not null check (due_on >= issued_on),
  status text not null default 'open' check (status in ('open', 'settled')),
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'settled') = (settled_at is not null))
);
create index receivables_open_idx on public.receivables (business_id, status, due_on);

create table public.absence_plans (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  created_by text not null references public.users (id),
  status text not null default 'draft' check (status in ('draft', 'activated', 'discarded')),
  instruction text not null,
  parsed jsonb not null,
  delegate_id text not null references public.employees (id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  destination text,
  owner_note text not null default '',
  limits jsonb not null,
  recommended jsonb not null,
  permissions jsonb not null,
  supplier_ids jsonb not null default '[]',
  commitments jsonb not null default '[]',
  forecast jsonb not null,
  facts jsonb not null,
  warnings jsonb not null default '[]',
  narrative jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index absence_plans_business_idx on public.absence_plans (business_id, status);

create table public.delegations (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  plan_id text not null unique references public.absence_plans (id),
  delegate_id text not null references public.employees (id),
  delegate_user_id text not null references public.users (id),
  granted_by text not null references public.users (id),
  status text not null
    check (status in ('scheduled', 'active', 'paused', 'ended', 'revoked', 'cancelled')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  per_payment_limit_paise bigint not null check (per_payment_limit_paise > 0),
  daily_limit_paise bigint not null,
  total_limit_paise bigint not null,
  reserve_paise bigint not null default 0 check (reserve_paise >= 0),
  owner_note text not null default '',
  activated_at timestamptz,
  paused_at timestamptz,
  ended_at timestamptz,
  end_reason text check (end_reason in ('returned', 'revoked', 'expired')),
  acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (per_payment_limit_paise <= daily_limit_paise),
  check (daily_limit_paise <= total_limit_paise)
);
-- The database itself guarantees at most one live handover per business.
create unique index delegations_one_live_idx on public.delegations (business_id)
  where status in ('scheduled', 'active', 'paused');
create index delegations_delegate_idx on public.delegations (delegate_id);

create table public.delegation_permissions (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  delegation_id text not null references public.delegations (id) on delete cascade,
  -- Owner-only abilities are not in this list, so they cannot be stored even by mistake.
  action text not null check (action in (
    'view_tasks', 'view_limited_balance', 'record_expense', 'record_collection',
    'pay_approved_suppliers', 'request_exception', 'view_assigned_invoices', 'upload_receipts'
  )),
  allowed boolean not null default false,
  granted_by text not null references public.users (id),
  updated_at timestamptz not null default now(),
  unique (delegation_id, action)
);

create table public.delegation_suppliers (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  delegation_id text not null references public.delegations (id) on delete cascade,
  supplier_id text not null references public.suppliers (id) on delete cascade,
  granted_by text not null references public.users (id),
  created_at timestamptz not null default now(),
  unique (delegation_id, supplier_id)
);

create table public.payment_requests (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  delegation_id text not null references public.delegations (id) on delete cascade,
  requested_by text not null references public.users (id),
  supplier_id text references public.suppliers (id) on delete set null,
  beneficiary text not null,
  obligation_id text references public.obligations (id) on delete set null,
  amount_paise bigint not null check (amount_paise > 0),
  method text not null check (method in ('upi', 'cash', 'bank')),
  note text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'clarification', 'completed', 'rejected')),
  reasons jsonb not null default '[]',
  idempotency_key text not null,
  fingerprint text not null,
  counts_towards_limit boolean not null default true,
  transaction_id text,
  thread jsonb not null default '[]',
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (business_id, idempotency_key)
);
create index payment_requests_status_idx on public.payment_requests (business_id, status);
create index payment_requests_usage_idx on public.payment_requests (delegation_id, status, decided_at);

create table public.transactions (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  occurred_at timestamptz not null,
  direction text not null check (direction in ('in', 'out', 'none')),
  kind text not null check (kind in (
    'sale', 'credit_sale', 'collection', 'supplier_payment', 'payroll', 'rent', 'utility',
    'expense', 'owner_drawing'
  )),
  category text not null,
  amount_paise bigint not null check (amount_paise > 0),
  method text not null check (method in ('upi', 'card', 'cash', 'bank', 'credit')),
  narration text not null default '',
  counterparty text not null default '',
  supplier_id text references public.suppliers (id) on delete set null,
  customer_id text references public.customers (id) on delete set null,
  employee_id text references public.employees (id) on delete set null,
  obligation_id text references public.obligations (id) on delete set null,
  receivable_id text references public.receivables (id) on delete set null,
  payment_request_id text unique references public.payment_requests (id) on delete set null,
  delegation_id text references public.delegations (id) on delete set null,
  created_by text references public.users (id) on delete set null,
  source text not null
    check (source in ('seed', 'delegate', 'owner', 'scheduled', 'simulator')),
  confidence numeric(4, 3) check (confidence between 0 and 1),
  reference text,
  flags jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create index transactions_time_idx on public.transactions (business_id, occurred_at desc);
create index transactions_kind_idx on public.transactions (business_id, kind, occurred_at desc);
create index transactions_supplier_idx on public.transactions (supplier_id, occurred_at desc);
create index transactions_delegation_idx on public.transactions (delegation_id)
  where delegation_id is not null;
-- A bill can be settled by one transaction only.
create unique index transactions_one_per_obligation_idx on public.transactions (obligation_id)
  where obligation_id is not null;

alter table public.obligations
  add constraint obligations_transaction_fk foreign key (transaction_id)
  references public.transactions (id) on delete set null;
alter table public.payment_requests
  add constraint payment_requests_transaction_fk foreign key (transaction_id)
  references public.transactions (id) on delete set null;

create table public.approval_decisions (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  payment_request_id text not null references public.payment_requests (id) on delete cascade,
  decided_by text not null references public.users (id),
  decision text not null check (decision in ('approve', 'reject', 'clarify')),
  note text not null default '',
  created_at timestamptz not null default now()
);
create index approval_decisions_request_idx on public.approval_decisions (payment_request_id);

create table public.tasks (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  delegation_id text not null references public.delegations (id) on delete cascade,
  assignee_id text not null references public.employees (id),
  kind text not null check (kind in ('pay_supplier', 'collect_due', 'operational')),
  title text not null,
  supplier_id text references public.suppliers (id) on delete set null,
  customer_id text references public.customers (id) on delete set null,
  obligation_id text references public.obligations (id) on delete set null,
  receivable_id text references public.receivables (id) on delete set null,
  amount_paise bigint check (amount_paise > 0),
  due_on date not null,
  status text not null default 'open'
    check (status in ('open', 'waiting', 'done', 'handed_back')),
  needs_approval boolean not null default false,
  completed_at timestamptz,
  completed_by text references public.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index tasks_delegation_idx on public.tasks (delegation_id, status, due_on);
create index tasks_obligation_idx on public.tasks (obligation_id);

create table public.recurring_patterns (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  key text not null,
  kind text not null,
  cadence text not null check (cadence in ('weekly', 'monthly', 'interval')),
  anchor jsonb not null,
  supplier_id text references public.suppliers (id) on delete cascade,
  employee_id text references public.employees (id) on delete cascade,
  label text not null,
  typical_amount_paise bigint not null check (typical_amount_paise > 0),
  low_amount_paise bigint not null,
  high_amount_paise bigint not null,
  confidence numeric(4, 3) not null check (confidence between 0 and 1),
  occurrences integer not null check (occurrences > 0),
  last_seen_on date not null,
  next_expected_on date,
  evidence_ids jsonb not null default '[]',
  detected_at timestamptz not null default now(),
  unique (business_id, key)
);

create table public.business_insights (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  key text not null,
  topic text not null,
  params jsonb not null,
  confidence numeric(4, 3) not null check (confidence between 0 and 1),
  evidence_ids jsonb not null default '[]',
  last_seen_on date not null,
  detected_at timestamptz not null default now(),
  unique (business_id, key)
);

create table public.memory_corrections (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  subject_key text not null,
  action text not null check (action in ('confirm', 'edit', 'dismiss')),
  changes jsonb not null default '{}',
  note text not null default '',
  created_by text not null references public.users (id),
  created_at timestamptz not null default now(),
  unique (business_id, subject_key)
);

create table public.ai_recommendations (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  plan_id text not null references public.absence_plans (id) on delete cascade,
  kind text not null,
  value jsonb not null,
  reason_key text not null,
  params jsonb not null default '{}',
  confidence numeric(4, 3) not null check (confidence between 0 and 1),
  evidence_ids jsonb not null default '[]',
  engine jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index ai_recommendations_plan_idx on public.ai_recommendations (plan_id);

create table public.forecasts (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  plan_id text not null references public.absence_plans (id) on delete cascade,
  delegation_id text references public.delegations (id) on delete cascade,
  kind text not null check (kind in ('revenue', 'expenses')),
  day date not null,
  low_paise bigint not null,
  mid_paise bigint not null,
  high_paise bigint not null,
  model text not null,
  created_at timestamptz not null default now(),
  unique (delegation_id, kind, day)
);

create table public.notifications (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  user_id text not null references public.users (id) on delete cascade,
  code text not null,
  params jsonb not null default '{}',
  severity text not null default 'info' check (severity in ('info', 'action', 'critical')),
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

create table public.audit_logs (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  actor_id text,
  actor_role text not null check (actor_role in ('owner', 'employee', 'presenter', 'system')),
  actor_name text not null,
  action text not null,
  outcome text not null check (outcome in ('ok', 'blocked', 'failed')),
  entity_type text,
  entity_id text,
  delegation_id text,
  params jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_logs_business_idx on public.audit_logs (business_id, created_at desc);
create index audit_logs_delegation_idx on public.audit_logs (delegation_id, created_at desc);

create table public.receipts (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  delegation_id text not null references public.delegations (id) on delete cascade,
  transaction_id text references public.transactions (id) on delete set null,
  task_id text references public.tasks (id) on delete set null,
  uploaded_by text not null references public.users (id),
  file_name text not null,
  mime_type text not null
    check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes integer not null check (size_bytes between 1 and 2000000),
  content_base64 text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);
create index receipts_delegation_idx on public.receipts (delegation_id);

-- Hints only. Rows say that something changed, never what or how much.
create table public.realtime_events (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  audience text not null,
  type text not null,
  payload jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index realtime_events_business_idx on public.realtime_events (business_id, created_at desc);

commit;
