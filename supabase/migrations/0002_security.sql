-- Row level security and realtime.
--
-- The API connects with a privileged role and enforces delegated authority itself. These policies
-- are the second wall: a browser holding a Supabase token can read what its role may read and can
-- write nothing at all, because no insert, update or delete policy exists.

begin;

create or replace function public.current_user_id()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.id from public.users u where u.auth_user_id = auth.uid()
$$;

create or replace function public.has_role(target_business text, wanted text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.users u on u.id = m.user_id
    where m.business_id = target_business
      and u.auth_user_id = auth.uid()
      and m.role = any (wanted)
  )
$$;

revoke all on function public.current_user_id() from public, anon;
revoke all on function public.has_role(text, text[]) from public, anon;
grant execute on function public.current_user_id() to authenticated;
grant execute on function public.has_role(text, text[]) to authenticated;

do $$
declare
  t text;
begin
  foreach t in array array[
    'users', 'businesses', 'memberships', 'employees', 'suppliers', 'customers', 'transactions',
    'obligations', 'receivables', 'recurring_patterns', 'business_insights', 'memory_corrections',
    'ai_recommendations', 'absence_plans', 'delegations', 'delegation_permissions',
    'delegation_suppliers', 'tasks', 'payment_requests', 'approval_decisions', 'notifications',
    'audit_logs', 'forecasts', 'receipts', 'realtime_events'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;

  -- Owners may read their own business. Employees get no general read access.
  foreach t in array array[
    'employees', 'suppliers', 'customers', 'transactions', 'obligations', 'receivables',
    'recurring_patterns', 'business_insights', 'memory_corrections', 'ai_recommendations',
    'absence_plans', 'delegations', 'delegation_permissions', 'delegation_suppliers', 'tasks',
    'payment_requests', 'approval_decisions', 'audit_logs', 'forecasts', 'receipts'
  ] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format(
      'create policy owner_reads on public.%I for select to authenticated '
      'using (public.has_role(business_id, array[''owner'']))', t);
  end loop;
end
$$;

grant select on public.businesses, public.memberships, public.notifications,
  public.realtime_events to authenticated;

create policy owner_reads on public.businesses for select to authenticated
  using (public.has_role(id, array['owner']));

create policy own_membership on public.memberships for select to authenticated
  using (user_id = public.current_user_id());

create policy own_notifications on public.notifications for select to authenticated
  using (user_id = public.current_user_id());

-- Policies run as the caller, who cannot read delegations, so the check needs its own function.
create or replace function public.holds_delegation(target text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.delegations d
    where d.id = target
      and d.delegate_user_id = public.current_user_id()
      and d.status = 'active'
      and now() < d.ends_at
  )
$$;
revoke all on function public.holds_delegation(text) from public, anon;
grant execute on function public.holds_delegation(text) to authenticated;

-- An employee sees their tasks and requests only while the delegation is live.
create policy delegate_reads_tasks on public.tasks for select to authenticated
  using (public.holds_delegation(delegation_id));

create policy delegate_reads_requests on public.payment_requests for select to authenticated
  using (requested_by = public.current_user_id() and public.holds_delegation(delegation_id));

create policy audience_reads on public.realtime_events for select to authenticated
  using (
    audience = public.current_user_id()
    or public.has_role(business_id, array['presenter'])
    or (audience in ('all', 'owner') and public.has_role(business_id, array['owner']))
    or (audience in ('all', 'employee') and public.has_role(business_id, array['employee']))
  );

-- Audit rows cannot be rewritten, even by the API's own role.
create or replace function public.audit_is_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_logs rows cannot be changed';
end
$$;

create trigger audit_logs_no_update
  before update on public.audit_logs
  for each row execute function public.audit_is_append_only();

alter publication supabase_realtime add table public.realtime_events;

commit;
