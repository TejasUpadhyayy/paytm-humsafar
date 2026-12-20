/** Shapes returned by the API. Amounts are integer paise everywhere. */

import type { Language } from "./i18n/languages";

export type Surface = "owner" | "employee" | "presenter";
export type Params = Record<string, unknown>;

export interface Engine {
  mode: "live" | "fallback";
  provider: string;
  model: string;
  reason: string;
}

export interface Narrative {
  headline: string;
  body: string;
  points: string[];
  engine: Engine;
  as_of?: string;
}

export interface Me {
  user: { id: string; name: string; language: Language };
  role: Surface;
  business: { id: string; name: string };
  now: string;
  realtime: { kind: "sse" } | { kind: "supabase"; url: string; key: string; token: string };
  ai: boolean;
}

export type Handling = "delegate" | "ask_me" | "schedule" | "owner";

export interface Commitment {
  key: string;
  kind: string;
  title: string;
  amount: number;
  low: number;
  high: number;
  due_on: string;
  source: "invoice" | "predicted";
  confidence: number;
  critical: boolean;
  supplier_id: string | null;
  obligation_id: string | null;
  invoice_number: string | null;
  status: string;
  overdue: boolean;
  evidence: string[];
}

export interface TimelineDay {
  day: string;
  away: boolean;
  in_paise: number;
  out_paise: number;
  revenue_paise: number;
  low_paise: number;
  mid_paise: number;
  high_paise: number;
  due: { key: string; title: string; amount_paise: number; critical: boolean }[];
}

export interface HistoryDay {
  day: string;
  in_paise: number;
  out_paise: number;
  revenue_paise: number;
  balance_paise: number;
}

export interface Transaction {
  id: string;
  at: string;
  direction: "in" | "out" | "none";
  kind: string;
  category: string;
  amount_paise: number;
  method: string;
  counterparty: string;
  narration: string;
  reference: string | null;
  source: string;
  confidence: number | null;
  delegated: boolean;
}

export interface PaymentRequest {
  id: string;
  beneficiary: string;
  amount_paise: number;
  status: "pending" | "clarification" | "completed" | "rejected";
  reasons: string[];
  note: string;
  method: string;
  thread: { from: "owner" | "employee"; text: string; at: string }[];
  created_at: string;
  decided_at: string | null;
  employee: string;
  supplier_id: string | null;
  invoice_number: string | null;
  due_on: string | null;
  bill_paise: number | null;
  history?: { amount_paise: number; at: string; average_paise: number } | null;
}

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  role: string;
  action: string;
  outcome: "ok" | "blocked" | "failed";
  params: Params;
}

export interface Allowance {
  per_payment_paise: number;
  daily_paise: number;
  total_paise: number;
  spent_today_paise: number;
  spent_total_paise: number;
  available_now_paise: number;
  left_today_paise: number;
}

export interface SupplierRef {
  id: string;
  name: string;
  category: string;
}

export interface Delegation {
  id: string;
  status: "scheduled" | "active" | "paused" | "ended" | "revoked" | "cancelled";
  delegate: { id: string; name: string; role: string; phone: string };
  starts_at: string;
  ends_at: string;
  ended_at: string | null;
  end_reason: string | null;
  destination: string | null;
  owner_note: string;
  limits: { per_payment: number; daily: number; total: number; reserve: number };
  allowance: Allowance;
  permissions: Record<string, boolean>;
  supplier_ids: string[];
  suppliers: SupplierRef[];
}

export interface OwnerHome {
  now: string;
  business: { name: string; location: string };
  balance_paise: number;
  today: {
    collected_paise: number;
    collections: number;
    expenses_paise: number;
    payments: number;
    usual_by_now_paise: number;
    by_method: Record<string, number>;
  };
  week: { items: (Commitment & { attention: boolean })[]; count: number; total_paise: number; attention: number };
  projection: {
    in_seven_days_paise: number;
    lowest_paise: number;
    lowest_day: string;
    reserve_paise: number;
    risk: number;
    timeline: TimelineDay[];
  };
  history: HistoryDay[];
  dues: { count: number; total_paise: number };
  requests: PaymentRequest[];
  recent: Transaction[];
  delegation: Delegation | null;
  welcome_back: string | null;
}

export interface Unusual {
  code: "possible_duplicate" | "unusual_expense";
  amount_paise: number;
  name: string;
  minutes: number;
  day: string;
  evidence: string[];
}

export interface DayComparison {
  day: string;
  expected_paise: number;
  actual_paise: number;
}

export interface Monitoring {
  now: string;
  status: Delegation["status"];
  health: "calm" | "check" | "needs_you";
  delegation: Delegation;
  balance_paise: number;
  revenue_paise: number;
  expected_paise: number;
  by_day: DayComparison[];
  expenses_paise: number;
  collected_dues_paise: number;
  done_count: number;
  remaining: Commitment[];
  tasks: { done: number; total: number };
  requests: PaymentRequest[];
  unusual: Unusual[];
  blocked: AuditEntry[];
  timeline: AuditEntry[];
  never: string[];
}

export interface Factor {
  key: string;
  points: number;
  out_of: number;
  reason_key: string;
  params: Params;
}

export interface Due {
  receivable_id: string;
  customer_id: string;
  customer: string;
  amount_paise: number;
  due_on: string;
  expected_on: string;
  overdue: boolean;
  usual_delay_days: number;
}

export interface Coded {
  code: string;
  params: Params;
}

export interface Simulation {
  start: string;
  end: string;
  days: number;
  delegate: { id: string; name: string } | null;
  opening_paise: number;
  revenue_paise: number;
  cash_in_paise: number;
  cash_out_paise: number;
  reserve_paise: number;
  lowest_paise: number;
  lowest_low_paise: number;
  lowest_day: string;
  shortfall_risk: number;
  timeline: TimelineDay[];
  commitments: (Commitment & { handling: Handling })[];
  approvals: number;
  unassigned: number;
  dues: Due[];
  score: number;
  band: "strong" | "fair" | "weak";
  score_if_prepared: number;
  factors: Factor[];
  advice: Coded[];
  model: { name: string; error: number; baseline_error: number; history_days: number };
}

export interface Question {
  code: string;
  field: "start_date" | "duration_days" | "delegate_id" | "text";
  params: Params;
  options: { label: string; value: string | number }[];
}

export interface Understanding {
  text: string;
  start_date: string | null;
  end_date: string | null;
  duration_days: number | null;
  delegate_id: string | null;
  delegate_name: string | null;
  destination: string | null;
  per_payment_cap_rupees: number | null;
  daily_cap_rupees: number | null;
  restrictions: string[];
  question: Question | null;
  engine: Engine;
}

export interface Recommendation {
  kind: string;
  value: number;
  reason_key: string;
  params: Params;
  confidence: number;
  evidence: string[];
}

export type LimitKey = "per_payment" | "daily" | "total" | "reserve";

export interface Plan {
  id: string;
  status: "draft" | "activated" | "discarded";
  instruction: string;
  parsed: Understanding;
  starts_at: string;
  ends_at: string;
  destination: string | null;
  days: number;
  owner_note: string;
  delegate: { id: string; name: string; role: string; phone: string; since: string };
  limits: Record<LimitKey, number>;
  recommended: Record<LimitKey | "operating_funds", Recommendation>;
  permissions: Record<string, boolean>;
  supplier_ids: string[];
  commitments: (Commitment & { handling: Handling; reason_key: string })[];
  forecast: {
    timeline: TimelineDay[];
    model: string;
    error: number;
    risk: number;
    lowest_paise: number;
    lowest_day: string;
    lowest_low_paise: number;
  };
  facts: { dues: Due[]; revenue_paise: number; cash_in_paise: number; cash_out_paise: number; opening_paise: number };
  warnings: (Coded & { severity: "info" | "warning" | "critical" })[];
  score: { score: number; band: "strong" | "fair" | "weak"; factors: Factor[] };
  catalogue: {
    grantable: string[];
    never: string[];
    suppliers: SupplierRef[];
    delegates: { id: string; name: string; role: string }[];
  };
}

export interface Pattern {
  key: string;
  kind: string;
  label: string;
  cadence: "weekly" | "monthly" | "interval";
  anchor: { weekdays?: number[]; day?: number; from_day?: number; to_day?: number; every_days?: number };
  typical_paise: number;
  low_paise: number;
  high_paise: number;
  confidence: number;
  occurrences: number;
  last_seen: string;
  next_expected: string | null;
  confirmed: boolean;
  evidence: string[];
  note: string | null;
}

export interface Insight {
  key: string;
  topic: string;
  params: Params;
  confidence: number;
  evidence: string[];
  last_seen: string;
  confirmed: boolean;
}

export interface Memory {
  patterns: Pattern[];
  insights: Insight[];
  dismissed: { key: string; label: string }[];
  records: number;
  since: string;
}

export interface Report {
  delegation: Delegation;
  since: string;
  until: string;
  finished: boolean;
  acknowledged: boolean;
  days: number;
  revenue_paise: number;
  expected_revenue_paise: number;
  expenses_paise: number;
  cash_in_paise: number;
  cash_out_paise: number;
  net_paise: number;
  closing_balance_paise: number;
  by_day: DayComparison[];
  by_kind: Record<string, number>;
  payments: Transaction[];
  other_payments: Transaction[];
  collections: Transaction[];
  collected_paise: number;
  actions: Record<string, number>;
  pending: EmployeeTask[];
  waiting: PaymentRequest[];
  blocked: AuditEntry[];
  unusual: Unusual[];
  follow_ups: (Coded & { link: string })[];
  timeline: AuditEntry[];
}

export interface EmployeeTask {
  id: string;
  kind: "pay_supplier" | "collect_due" | "operational";
  title: string;
  amount_paise: number | null;
  due_on: string;
  status: "open" | "waiting" | "done" | "handed_back";
  needs_approval: boolean;
  supplier_id: string | null;
  obligation_id: string | null;
  receivable_id: string | null;
  exact: boolean;
  invoice_number: string | null;
  completed_at: string | null;
}

export interface EmployeeHome {
  now: string;
  business: string;
  owner: string;
  me: string;
  access: "none" | Delegation["status"];
  starts_at?: string;
  ended_at?: string | null;
  delegation: (Omit<Delegation, "delegate" | "limits"> & {
    limits: { per_payment: number; daily: number; total: number };
    safe_balance_paise?: number;
  }) | null;
  never: string[];
  tasks?: EmployeeTask[];
  requests?: PaymentRequest[];
  activity?: AuditEntry[];
}

export interface Notification {
  id: string;
  code: string;
  params: Params;
  severity: "info" | "action" | "critical";
  link: string | null;
  read: boolean;
  at: string;
}

export interface StageState {
  latest: { id: string; status: Delegation["status"] } | null;
  /** Audit actions recorded during the latest handover. */
  seen: string[];
  now: string;
  balance_paise: number;
  records: number;
  delegation: Delegation | null;
  pending: number;
  ai: { provider: string; model: string } | null;
  timeline: AuditEntry[];
}
