-- Operator team roles. Every operator keeps read access; actions depend on the role:
--   admin   : everything (stores, team, settings) + credit + finance
--   analyst : credit analysis (start review, decide)
--   finance : payments, boletos, write-offs, agreements, cancellations, payouts, store fees
-- Existing operators become admins. Functions below are the current definitions with the generic
-- operator check replaced by the permission of their group (generated from the live database).

-- Team events have no store.
alter table public.audit_events alter column store_id drop not null;

alter table public.user_memberships add column operator_role text
  check (operator_role is null or operator_role in ('admin', 'analyst', 'finance'));
update public.user_memberships set operator_role = 'admin' where role = 'operator';
alter table public.user_memberships add constraint user_memberships_operator_role_pair
  check ((role = 'operator') = (operator_role is not null));

create function private.operator_can(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_memberships m
    where m.user_id = (select auth.uid()) and m.active and m.role = 'operator'
      and (m.operator_role = 'admin'
        or (p_permission = 'credit' and m.operator_role = 'analyst')
        or (p_permission = 'finance' and m.operator_role = 'finance'))
  ) and (select private.mfa_satisfied())
$$;
revoke all on function private.operator_can(text) from public;
grant execute on function private.operator_can(text) to authenticated;

-- Team management (admins only).
create function public.operator_team()
returns table (user_id uuid, email text, operator_role text, active boolean, last_sign_in_at timestamptz, mfa_enabled boolean, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select m.user_id, u.email::text, m.operator_role, m.active, u.last_sign_in_at,
    exists (select 1 from auth.mfa_factors f where f.user_id = m.user_id and f.status = 'verified'), m.created_at
  from public.user_memberships m join auth.users u on u.id = m.user_id
  where m.role = 'operator'
  order by m.created_at;
end;
$$;

create function public.assign_operator(p_user_id uuid, p_operator_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_operator_role not in ('admin', 'analyst', 'finance') then raise exception 'invalid role' using errcode = '22023'; end if;
  if exists (select 1 from public.user_memberships where user_id = p_user_id and role <> 'operator') then
    raise exception 'user belongs to a store' using errcode = '23505';
  end if;
  insert into public.user_memberships (user_id, role, operator_role, active)
  values (p_user_id, 'operator', p_operator_role, true)
  on conflict (user_id) do update set operator_role = excluded.operator_role, active = true;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'operator.assigned', jsonb_build_object('user_id', p_user_id, 'operator_role', p_operator_role));
end;
$$;

create function public.set_operator_access(p_user_id uuid, p_operator_role text, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_operator_role not in ('admin', 'analyst', 'finance') or p_active is null then raise exception 'invalid role' using errcode = '22023'; end if;
  update public.user_memberships set operator_role = p_operator_role, active = p_active
  where user_id = p_user_id and role = 'operator';
  if not found then raise exception 'operator not found' using errcode = 'P0002'; end if;
  -- Never leave the platform without an active admin.
  if not exists (select 1 from public.user_memberships where role = 'operator' and operator_role = 'admin' and active) then
    raise exception 'at least one active admin is required' using errcode = '22023';
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'operator.access_changed', jsonb_build_object('user_id', p_user_id, 'operator_role', p_operator_role, 'active', p_active));
end;
$$;

revoke all on function public.operator_team() from public, anon;
grant execute on function public.operator_team() to authenticated;
revoke all on function public.assign_operator(uuid, text) from public, anon;
grant execute on function public.assign_operator(uuid, text) to authenticated;
revoke all on function public.set_operator_access(uuid, text, boolean) from public, anon;
grant execute on function public.set_operator_access(uuid, text, boolean) to authenticated;


-- assign_store_membership: admin
CREATE OR REPLACE FUNCTION public.assign_store_membership(p_user_id uuid, p_store_id uuid, p_role text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (select private.operator_can('admin')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_role not in ('store_admin', 'store_staff') then
    raise exception 'invalid store role' using errcode = '22023';
  end if;
  if not exists (select 1 from public.stores where id = p_store_id and active) then
    raise exception 'active store required' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.user_memberships where user_id = p_user_id and role = 'operator') then
    raise exception 'an operator cannot be assigned to a store' using errcode = '22023';
  end if;
  if exists (select 1 from public.user_memberships where user_id = p_user_id and store_id is distinct from p_store_id) then
    raise exception 'user is already assigned to another store' using errcode = '23505';
  end if;
  insert into public.user_memberships (user_id, store_id, role, active)
  values (p_user_id, p_store_id, p_role, true)
  on conflict (user_id) do update set role = excluded.role, active = true;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.member_assigned', jsonb_build_object('target_user_id', p_user_id, 'role', p_role));
end;
$function$
;

-- cancel_agreement: finance
CREATE OR REPLACE FUNCTION public.cancel_agreement(p_agreement_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_agreement public.agreements;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(coalesce(trim(p_reason), '')) not between 3 and 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_agreement from public.agreements where id = p_agreement_id for update;
  if not found or v_agreement.status <> 'active' then raise exception 'agreement not active' using errcode = '22023'; end if;
  if exists (select 1 from public.agreement_installments where agreement_id = v_agreement.id and status = 'paid') then
    raise exception 'agreement has paid installments' using errcode = '22023';
  end if;
  update public.agreement_installments set status = 'cancelled' where agreement_id = v_agreement.id and status = 'open';
  update public.installments i set status = it.previous_status, agreement_id = null
  from public.agreement_items it where it.agreement_id = v_agreement.id and it.installment_id = i.id;
  update public.agreements set status = 'cancelled', cancelled_at = now() where id = v_agreement.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  select v_agreement.store_id, s.application_id, (select auth.uid()), 'agreement.cancelled',
    jsonb_build_object('agreement_id', v_agreement.id, 'reason', trim(p_reason))
  from public.sales s where s.id = v_agreement.sale_id;
end;
$function$
;

-- cancel_installment: finance
CREATE OR REPLACE FUNCTION public.cancel_installment(p_installment_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_installment public.installments;
  v_application_id uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then
    raise exception 'reason required' using errcode = '22023';
  end if;
  select * into v_installment from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_installment.status in ('paid', 'cancelled') then raise exception 'installment already paid or cancelled' using errcode = '22023'; end if;
  update public.notification_jobs set status = 'cancelled', updated_at = now() where installment_id = v_installment.id and status = 'scheduled';
  update public.installments set status = 'cancelled' where id = v_installment.id;
  select application_id into v_application_id from public.sales where id = v_installment.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_installment.store_id, v_application_id, (select auth.uid()), 'installment.cancelled',
    jsonb_build_object('reason', trim(p_reason), 'installment_id', v_installment.id, 'installment_number', v_installment.installment_number));
end;
$function$
;

-- cancel_sale: finance
CREATE OR REPLACE FUNCTION public.cancel_sale(p_sale_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sale public.sales;
  v_cancelled integer;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then
    raise exception 'reason required' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  if v_sale.status <> 'active' then raise exception 'sale is not active' using errcode = '22023'; end if;

  update public.notification_jobs set status = 'cancelled', updated_at = now()
  where status = 'scheduled' and installment_id in (
    select id from public.installments where sale_id = v_sale.id and status not in ('paid', 'cancelled')
  );
  update public.installments set status = 'cancelled' where sale_id = v_sale.id and status not in ('paid', 'cancelled');
  get diagnostics v_cancelled = row_count;
  update public.sales
  set status = 'cancelled', entry_status = case when entry_status = 'pending' then 'cancelled' else entry_status end
  where id = v_sale.id;
  update public.applications set status = 'cancelled', updated_at = now() where id = v_sale.application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'sale.cancelled',
    jsonb_build_object('reason', trim(p_reason), 'sale_id', v_sale.id, 'cancelled_installments', v_cancelled));
end;
$function$
;

-- cancel_store_fee: finance
CREATE OR REPLACE FUNCTION public.cancel_store_fee(p_fee_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_fee public.store_fees;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_fee from public.store_fees where id = p_fee_id for update;
  if not found or v_fee.status <> 'open' then raise exception 'fee not open' using errcode = '22023'; end if;
  update public.store_fees set status = 'cancelled', note = trim(p_reason) where id = v_fee.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_fee.store_id, (select auth.uid()), 'fee.cancelled', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month, 'reason', trim(p_reason)));
end;
$function$
;

-- create_agreement: finance
CREATE OR REPLACE FUNCTION public.create_agreement(p_sale_id uuid, p_installment_ids uuid[], p_discount_bps integer, p_entry_cents bigint, p_installment_count integer, p_first_due_on date, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sale public.sales;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_item record;
  v_original bigint := 0;
  v_late bigint := 0;
  v_share bigint := 0;
  v_discount bigint;
  v_total bigint;
  v_rest bigint;
  v_part bigint;
  v_remainder bigint;
  v_agreement uuid;
  v_offset integer;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_installment_ids is null or cardinality(p_installment_ids) = 0 or p_discount_bps is null or p_discount_bps not between 0 and 10000
    or p_entry_cents is null or p_entry_cents < 0 or p_installment_count is null or p_installment_count not between 1 and 48
    or p_first_due_on is null or p_first_due_on < v_today or p_first_due_on > v_today + 90 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid agreement terms' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or v_sale.status <> 'active' then raise exception 'sale not active' using errcode = '22023'; end if;
  if exists (select 1 from public.agreements where sale_id = v_sale.id and status = 'active') then
    raise exception 'sale already has an active agreement' using errcode = '22023';
  end if;
  if (select count(*) from public.installments where id = any(p_installment_ids) and sale_id = v_sale.id and status not in ('paid', 'cancelled'))
    <> cardinality(p_installment_ids) then
    raise exception 'installments must be open and belong to the sale' using errcode = '22023';
  end if;

  insert into public.agreements (store_id, sale_id, original_cents, late_charges_cents, discount_cents, total_cents, entry_cents, installment_count, store_share_cents, note, created_by)
  values (v_sale.store_id, v_sale.id, 1, 0, 0, 1, 0, p_installment_count, 0, nullif(trim(p_note), ''), (select auth.uid()))
  returning id into v_agreement;

  for v_item in
    select i.id, i.status, i.amount_cents, i.due_on, r.before_cents, r.upto_cents
    from public.installments i cross join lateral private.installment_principal_range(i.id) r
    where i.id = any(p_installment_ids) order by i.installment_number
    for update of i
  loop
    insert into public.agreement_items (agreement_id, installment_id, previous_status, amount_cents, late_charges_cents, store_share_cents)
    values (v_agreement, v_item.id, v_item.status, v_item.amount_cents,
      private.late_charges_cents(v_item.amount_cents, v_item.due_on, v_today),
      private.net_payout_cents(v_sale.id, v_sale.entry_cents + v_item.before_cents, v_sale.entry_cents + v_item.upto_cents));
    update public.installments set status = 'cancelled', agreement_id = v_agreement where id = v_item.id;
    update public.notification_jobs set status = 'cancelled', updated_at = now() where installment_id = v_item.id and status = 'scheduled';
  end loop;
  select sum(amount_cents), sum(late_charges_cents), sum(store_share_cents) into v_original, v_late, v_share
  from public.agreement_items where agreement_id = v_agreement;

  v_discount := round(v_late::numeric * p_discount_bps / 10000)::bigint;
  v_total := v_original + v_late - v_discount;
  if p_entry_cents >= v_total then raise exception 'entry must be lower than the total' using errcode = '22023'; end if;
  update public.agreements set original_cents = v_original, late_charges_cents = v_late, discount_cents = v_discount,
    total_cents = v_total, entry_cents = p_entry_cents, store_share_cents = v_share
  where id = v_agreement;

  v_offset := 0;
  if p_entry_cents > 0 then
    insert into public.agreement_installments (agreement_id, store_id, number, is_entry, due_on, amount_cents)
    values (v_agreement, v_sale.store_id, 1, true, v_today, p_entry_cents);
    v_offset := 1;
  end if;
  v_rest := v_total - p_entry_cents;
  v_part := v_rest / p_installment_count;
  v_remainder := v_rest - v_part * p_installment_count;
  insert into public.agreement_installments (agreement_id, store_id, number, due_on, amount_cents)
  select v_agreement, v_sale.store_id, v_offset + n,
    (p_first_due_on + make_interval(months => n - 1))::date,
    v_part + case when n <= v_remainder then 1 else 0 end
  from generate_series(1, p_installment_count) as s(n);

  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'agreement.created',
    jsonb_build_object('agreement_id', v_agreement, 'installments', cardinality(p_installment_ids), 'total_cents', v_total,
      'discount_cents', v_discount, 'store_share_cents', v_share));
  return v_agreement;
end;
$function$
;

-- create_store: admin
CREATE OR REPLACE FUNCTION public.create_store(p_name text, p_slug text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_store_id uuid;
begin
  if not (select private.operator_can('admin')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  insert into public.stores (name, slug)
  values (trim(p_name), lower(trim(p_slug)))
  returning id into v_store_id;
  insert into public.audit_events (store_id, actor_id, event_type)
  values (v_store_id, (select auth.uid()), 'store.created');
  return v_store_id;
end;
$function$
;

-- mark_agreement_installment_paid: finance
CREATE OR REPLACE FUNCTION public.mark_agreement_installment_paid(p_id uuid, p_paid_on date, p_note text DEFAULT NULL::text, p_received_cents bigint DEFAULT NULL::bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_item public.agreement_installments;
  v_agreement public.agreements;
  v_sale public.sales;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_received bigint;
  v_before bigint;
  v_share bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 365 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid payment date or note' using errcode = '22023';
  end if;
  select * into v_item from public.agreement_installments where id = p_id for update;
  if not found then raise exception 'agreement installment not found' using errcode = 'P0002'; end if;
  if v_item.status <> 'open' then raise exception 'agreement installment not open' using errcode = '22023'; end if;
  select * into v_agreement from public.agreements where id = v_item.agreement_id for update;
  if v_agreement.status <> 'active' then raise exception 'agreement not active' using errcode = '22023'; end if;
  select * into v_sale from public.sales where id = v_agreement.sale_id;
  v_received := coalesce(p_received_cents, v_item.amount_cents + private.late_charges_cents(v_item.amount_cents, v_item.due_on, p_paid_on));
  if v_received < v_item.amount_cents or v_received > v_item.amount_cents * 3 then
    raise exception 'received amount out of range' using errcode = '22023';
  end if;

  update public.agreement_installments
  set status = 'paid', paid_at = (p_paid_on + time '12:00') at time zone 'America/Sao_Paulo', paid_amount_cents = v_received,
      late_charges_cents = v_received - v_item.amount_cents
  where id = v_item.id;
  select coalesce(sum(amount_cents), 0) into v_before from public.agreement_installments where agreement_id = v_agreement.id and number < v_item.number;
  v_share := floor(v_agreement.store_share_cents::numeric * (v_before + v_item.amount_cents) / v_agreement.total_cents)::bigint
    - floor(v_agreement.store_share_cents::numeric * v_before / v_agreement.total_cents)::bigint;
  if v_share > 0 then
    insert into public.store_payouts (store_id, sale_id, agreement_installment_id, source, amount_cents, gross_cents, commission_cents)
    values (v_agreement.store_id, v_agreement.sale_id, v_item.id, 'agreement', v_share, v_item.amount_cents, 0)
    on conflict do nothing;
  end if;
  if not exists (select 1 from public.agreement_installments where agreement_id = v_agreement.id and status = 'open') then
    update public.agreements set status = 'completed' where id = v_agreement.id;
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_agreement.store_id, v_sale.application_id, (select auth.uid()), 'agreement.installment_paid',
    jsonb_build_object('agreement_id', v_agreement.id, 'installment_number', v_item.number, 'received_cents', v_received,
      'payout_cents', v_share, 'paid_on', p_paid_on, 'note', nullif(trim(p_note), '')));
end;
$function$
;

-- mark_entry_paid: finance
CREATE OR REPLACE FUNCTION public.mark_entry_paid(p_sale_id uuid, p_paid_on date, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sale public.sales;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 365 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid payment date or note' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  if v_sale.entry_status <> 'pending' then raise exception 'entry is not pending' using errcode = '22023'; end if;
  perform private.settle_entry(
    v_sale.id, (p_paid_on + time '12:00') at time zone 'America/Sao_Paulo', 'entry.paid_manual', (select auth.uid()),
    jsonb_build_object('method', 'manual', 'paid_on', p_paid_on, 'note', nullif(trim(p_note), ''))
  );
end;
$function$
;

-- mark_installment_paid: finance
CREATE OR REPLACE FUNCTION public.mark_installment_paid(p_installment_id uuid, p_paid_on date, p_note text DEFAULT NULL::text, p_received_cents bigint DEFAULT NULL::bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_installment public.installments;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_received bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 365 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid payment date or note' using errcode = '22023';
  end if;
  select * into v_installment from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_installment.status in ('paid', 'cancelled') then
    raise exception 'installment already paid or cancelled' using errcode = '22023';
  end if;
  v_received := coalesce(p_received_cents, v_installment.amount_cents + private.late_charges_cents(v_installment.amount_cents, v_installment.due_on, p_paid_on));
  if v_received < v_installment.amount_cents or v_received > v_installment.amount_cents * 3 then
    raise exception 'received amount out of range' using errcode = '22023';
  end if;
  perform private.settle_installment(
    v_installment.id, (p_paid_on + time '12:00') at time zone 'America/Sao_Paulo', 'installment.paid_manual', (select auth.uid()),
    jsonb_build_object('method', 'manual', 'paid_on', p_paid_on, 'note', nullif(trim(p_note), ''), 'received_cents', v_received)
  );
  update public.installments
  set paid_amount_cents = v_received, late_charges_cents = v_received - v_installment.amount_cents
  where id = v_installment.id;
end;
$function$
;

-- mark_store_fee_paid: finance
CREATE OR REPLACE FUNCTION public.mark_store_fee_paid(p_fee_id uuid, p_paid_on date, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_fee public.store_fees;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 365 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid payment date or note' using errcode = '22023';
  end if;
  select * into v_fee from public.store_fees where id = p_fee_id for update;
  if not found or v_fee.status <> 'open' then raise exception 'fee not open' using errcode = '22023'; end if;
  update public.store_fees
  set status = 'paid', paid_at = (p_paid_on + time '12:00') at time zone 'America/Sao_Paulo', paid_method = 'manual', note = nullif(trim(p_note), '')
  where id = v_fee.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_fee.store_id, (select auth.uid()), 'fee.paid_manual', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month, 'paid_on', p_paid_on, 'note', nullif(trim(p_note), '')));
end;
$function$
;

-- register_agreement_boleto: finance
CREATE OR REPLACE FUNCTION public.register_agreement_boleto(p_id uuid, p_boleto_url text, p_digitable_line text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_item public.agreement_installments;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_boleto_url is null or p_boleto_url !~ '^https://' or length(coalesce(p_digitable_line, '')) > 120 then
    raise exception 'invalid boleto' using errcode = '22023';
  end if;
  select * into v_item from public.agreement_installments where id = p_id for update;
  if not found or v_item.status <> 'open' then raise exception 'agreement installment not open' using errcode = '22023'; end if;
  update public.agreement_installments set boleto_url = p_boleto_url, digitable_line = nullif(trim(p_digitable_line), '') where id = p_id;
end;
$function$
;

-- register_installment_boleto: finance
CREATE OR REPLACE FUNCTION public.register_installment_boleto(p_installment_id uuid, p_boleto_url text, p_digitable_line text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_installment public.installments;
  v_application_id uuid;
begin
  if not (select private.operator_can('finance')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_boleto_url is null or p_boleto_url !~ '^https://[^[:space:]]+$' or length(p_boleto_url) > 2048
    or length(coalesce(p_digitable_line, '')) > 120 then
    raise exception 'invalid boleto details' using errcode = '22023';
  end if;
  select * into v_installment from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_installment.status <> 'scheduled' or v_installment.boleto_url is not null then
    raise exception 'installment already has a boleto or cannot be issued' using errcode = '22023';
  end if;
  update public.installments
  set status = 'issued', boleto_url = p_boleto_url, digitable_line = nullif(trim(p_digitable_line), ''), issued_at = now()
  where id = v_installment.id;
  select s.application_id into v_application_id
  from public.sales s where s.id = v_installment.sale_id and s.store_id = v_installment.store_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_installment.store_id, v_application_id, (select auth.uid()), 'boleto.registered',
    jsonb_build_object('installment_id', v_installment.id, 'installment_number', v_installment.installment_number, 'registered_by', 'operator'));
end;
$function$
;

-- register_store_fee_boleto: finance
CREATE OR REPLACE FUNCTION public.register_store_fee_boleto(p_fee_id uuid, p_boleto_url text, p_digitable_line text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_fee public.store_fees;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_boleto_url is null or p_boleto_url !~ '^https://[^[:space:]]+$' or length(p_boleto_url) > 2048 or length(coalesce(p_digitable_line, '')) > 120 then
    raise exception 'invalid boleto details' using errcode = '22023';
  end if;
  select * into v_fee from public.store_fees where id = p_fee_id for update;
  if not found or v_fee.status <> 'open' then raise exception 'fee not open' using errcode = '22023'; end if;
  update public.store_fees set boleto_url = p_boleto_url, digitable_line = nullif(trim(p_digitable_line), '') where id = v_fee.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_fee.store_id, (select auth.uid()), 'fee.boleto_registered', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month));
end;
$function$
;

-- retry_notification_job: finance
CREATE OR REPLACE FUNCTION public.retry_notification_job(p_job_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_job public.notification_jobs;
  v_application_id uuid;
begin
  if not (select private.operator_can('finance')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  select * into v_job from public.notification_jobs where id = p_job_id for update;
  if not found then raise exception 'notification job not found' using errcode = 'P0002'; end if;
  if v_job.status <> 'failed' then raise exception 'only failed jobs can be retried' using errcode = '22023'; end if;
  select s.application_id into v_application_id
  from public.installments i join public.sales s on s.id = i.sale_id and s.store_id = i.store_id
  where i.id = v_job.installment_id and i.store_id = v_job.store_id;
  update public.notification_jobs
  set status = 'scheduled', attempts = 0, last_error_code = null, updated_at = now()
  where id = p_job_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_job.store_id, v_application_id, (select auth.uid()), 'notification.retry_requested',
    jsonb_build_object('channel', v_job.channel, 'job_id', v_job.id));
end;
$function$
;

-- retry_store_payout: finance
CREATE OR REPLACE FUNCTION public.retry_store_payout(p_payout_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_payout public.store_payouts;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_payout from public.store_payouts where id = p_payout_id for update;
  if not found or v_payout.status not in ('failed', 'processing') then
    raise exception 'payout cannot be retried' using errcode = '22023';
  end if;
  update public.store_payouts
  set status = 'pending', last_error_code = null,
      key_generation = key_generation + case when v_payout.status = 'failed' then 1 else 0 end
  where id = v_payout.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_payout.store_id, (select auth.uid()), 'payout.retry_requested', jsonb_build_object('payout_id', v_payout.id, 'previous_status', v_payout.status));
end;
$function$
;

-- review_application: credit
CREATE OR REPLACE FUNCTION public.review_application(p_application_id uuid, p_action text, p_reason text DEFAULT NULL::text, p_approved_sale_amount_cents bigint DEFAULT NULL::bigint, p_approved_entry_cents bigint DEFAULT NULL::bigint, p_approved_installment_count integer DEFAULT NULL::integer, p_approved_addon_rate_bps integer DEFAULT 0, p_valid_until date DEFAULT NULL::date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_application public.applications;
  v_status text;
  v_total_installments_cents bigint;
  v_installment_cents bigint;
begin
  if not (select private.operator_can('credit')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_action not in ('approved', 'rejected', 'needs_information') then
    raise exception 'invalid decision' using errcode = '22023';
  end if;
  if p_action in ('rejected', 'needs_information') and length(trim(coalesce(p_reason, ''))) not between 3 and 500 then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  if p_action = 'approved' and (
    coalesce(p_approved_sale_amount_cents, 0) <= 0
    or coalesce(p_approved_entry_cents, -1) < 0
    or coalesce(p_approved_entry_cents, 0) >= coalesce(p_approved_sale_amount_cents, 0)
    or coalesce(p_approved_installment_count, 0) not between 1 and 48
    or coalesce(p_approved_addon_rate_bps, -1) not between 0 and 10000
    or p_valid_until is null or p_valid_until < (now() at time zone 'America/Sao_Paulo')::date
  ) then
    raise exception 'approved terms are incomplete or invalid' using errcode = '22023';
  end if;

  select * into v_application from public.applications where id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status not in ('submitted', 'in_review') then
    raise exception 'application cannot be reviewed from current status' using errcode = '22023';
  end if;
  if p_action = 'approved' and p_approved_sale_amount_cents > v_application.proposed_sale_amount_cents then
    raise exception 'approved sale amount cannot exceed the proposal' using errcode = '22023';
  end if;
  if p_action = 'approved' then
    v_total_installments_cents := (p_approved_sale_amount_cents - p_approved_entry_cents)
      + p_approved_installment_count::bigint
        * round(p_approved_sale_amount_cents::numeric * p_approved_addon_rate_bps / 10000)::bigint;
    v_installment_cents := ceil(v_total_installments_cents::numeric / p_approved_installment_count)::bigint;
  end if;

  v_status := case p_action
    when 'approved' then 'approved'
    when 'rejected' then 'rejected'
    else 'needs_information'
  end;
  insert into public.application_decisions (
    store_id, application_id, operator_id, action, reason, approved_sale_amount_cents,
    approved_entry_cents, approved_installment_count, approved_installment_cents,
    approved_payment_frequency, approved_addon_rate_bps, approved_total_installments_cents,
    pricing_version, valid_until
  ) values (
    v_application.store_id, p_application_id, (select auth.uid()), p_action, nullif(trim(p_reason), ''),
    p_approved_sale_amount_cents, p_approved_entry_cents, p_approved_installment_count,
    v_installment_cents, case when p_action = 'approved' then v_application.proposed_payment_frequency end,
    p_approved_addon_rate_bps, v_total_installments_cents, 1, p_valid_until
  );
  update public.applications set status = v_status, updated_at = now() where id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_application.store_id, p_application_id, (select auth.uid()), 'application.' || p_action,
    jsonb_build_object('valid_until', p_valid_until, 'payment_frequency', v_application.proposed_payment_frequency,
      'addon_rate_bps', p_approved_addon_rate_bps, 'pricing_version', 1,
      'total_installments_cents', v_total_installments_cents));
  insert into public.user_notifications (user_id, store_id, application_id, event_type)
  select m.user_id, v_application.store_id, p_application_id, 'application.' || p_action
  from public.user_memberships as m
  where m.store_id = v_application.store_id and m.role in ('store_admin', 'store_staff') and m.active;
end;
$function$
;

-- set_beneficiary_contact: admin
CREATE OR REPLACE FUNCTION public.set_beneficiary_contact(p_legal_name text, p_cnpj text, p_phone text, p_email text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cnpj text := regexp_replace(coalesce(p_cnpj, ''), '\D', '', 'g');
  v_email text := lower(trim(coalesce(p_email, '')));
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if v_cnpj <> '' and length(v_cnpj) <> 14 then raise exception 'invalid cnpj' using errcode = '22023'; end if;
  if v_email <> '' and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid email' using errcode = '22023'; end if;
  update public.platform_settings
  set beneficiary_legal_name = left(trim(coalesce(p_legal_name, '')), 180),
      beneficiary_cnpj = v_cnpj,
      support_phone = left(trim(coalesce(p_phone, '')), 30),
      support_email = v_email,
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$function$
;

-- set_collection_policy: admin
CREATE OR REPLACE FUNCTION public.set_collection_policy(p_late_fee_bps integer, p_late_interest_monthly_bps integer, p_reminder_days_before integer, p_overdue_reminder_days integer[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  update public.platform_settings
  set late_fee_bps = p_late_fee_bps,
      late_interest_monthly_bps = p_late_interest_monthly_bps,
      reminder_days_before = p_reminder_days_before,
      overdue_reminder_days = (select coalesce(array_agg(distinct d order by d), '{}') from unnest(coalesce(p_overdue_reminder_days, '{}')) d),
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$function$
;

-- set_default_addon_rate: admin
CREATE OR REPLACE FUNCTION public.set_default_addon_rate(p_rate_bps integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (select private.operator_can('admin')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_rate_bps is null or p_rate_bps not between 0 and 10000 then
    raise exception 'rate must be between 0 and 100 percent' using errcode = '22023';
  end if;
  update public.platform_settings
  set default_addon_rate_bps = p_rate_bps, updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$function$
;

-- set_default_payment_rates: admin
CREATE OR REPLACE FUNCTION public.set_default_payment_rates(p_monthly_rate_bps integer, p_weekly_rate_bps integer, p_fortnightly_rate_bps integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (select private.operator_can('admin')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_monthly_rate_bps is null or p_monthly_rate_bps not between 0 and 10000
    or p_weekly_rate_bps is null or p_weekly_rate_bps not between 0 and 10000
    or p_fortnightly_rate_bps is null or p_fortnightly_rate_bps not between 0 and 10000 then
    raise exception 'rates must be between 0 and 100 percent' using errcode = '22023';
  end if;
  update public.platform_settings
  set default_addon_rate_bps = p_monthly_rate_bps,
      default_weekly_rate_bps = p_weekly_rate_bps,
      default_fortnightly_rate_bps = p_fortnightly_rate_bps,
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$function$
;

-- set_operator_alert_phones: admin
CREATE OR REPLACE FUNCTION public.set_operator_alert_phones(p_phones text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_clean text := regexp_replace(coalesce(p_phones, ''), '[^0-9,]', '', 'g');
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(v_clean) > 200 then raise exception 'too many phones' using errcode = '22023'; end if;
  update public.platform_settings set operator_alert_phones = v_clean, updated_by = (select auth.uid()), updated_at = now() where singleton;
end;
$function$
;

-- set_platform_fees: admin
CREATE OR REPLACE FUNCTION public.set_platform_fees(p_commission_rate_bps integer, p_monthly_fee_cents bigint, p_setup_fee_cents bigint, p_trial_days integer, p_setup_block_days integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_commission_rate_bps is null or p_commission_rate_bps not between 0 and 10000
    or p_monthly_fee_cents is null or p_monthly_fee_cents not between 0 and 10000000
    or p_setup_fee_cents is null or p_setup_fee_cents not between 0 and 10000000
    or p_trial_days is null or p_trial_days not between 0 and 365
    or p_setup_block_days is null or p_setup_block_days not between 0 and 90 then
    raise exception 'invalid fee settings' using errcode = '22023';
  end if;
  update public.platform_settings
  set commission_rate_bps = p_commission_rate_bps, monthly_fee_cents = p_monthly_fee_cents,
      setup_fee_cents = p_setup_fee_cents, trial_days = p_trial_days, setup_block_days = p_setup_block_days,
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$function$
;

-- set_store_active: admin
CREATE OR REPLACE FUNCTION public.set_store_active(p_store_id uuid, p_active boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (select private.operator_can('admin')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  update public.stores set active = p_active where id = p_store_id;
  if not found then raise exception 'store not found' using errcode = 'P0002'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.status_changed', jsonb_build_object('active', p_active));
end;
$function$
;

-- set_store_membership_active: admin
CREATE OR REPLACE FUNCTION public.set_store_membership_active(p_user_id uuid, p_active boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_membership public.user_memberships;
begin
  if not (select private.operator_can('admin')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  select * into v_membership from public.user_memberships where user_id = p_user_id for update;
  if not found or v_membership.role = 'operator' then
    raise exception 'store membership not found' using errcode = 'P0002';
  end if;
  update public.user_memberships set active = p_active where user_id = p_user_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_membership.store_id, (select auth.uid()), 'store.member_status_changed',
    jsonb_build_object('target_user_id', p_user_id, 'active', p_active));
end;
$function$
;

-- set_store_payout_destination: admin
CREATE OR REPLACE FUNCTION public.set_store_payout_destination(p_store_id uuid, p_method text, p_destination text, p_pix_key_type text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_method not in ('transfer', 'pix') or nullif(trim(p_destination), '') is null or length(p_destination) > 140
    or (p_method = 'pix' and p_pix_key_type not in ('CPF', 'CNPJ', 'EMAIL', 'PHONE', 'RANDOM')) then
    raise exception 'invalid payout destination' using errcode = '22023';
  end if;
  update public.stores
  set payout_method = p_method, payout_destination = trim(p_destination),
      payout_pix_key_type = case when p_method = 'pix' then p_pix_key_type else null end
  where id = p_store_id;
  if not found then raise exception 'store not found' using errcode = 'P0002'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.payout_destination_updated', jsonb_build_object('method', p_method));
end;
$function$
;

-- start_application_review: credit
CREATE OR REPLACE FUNCTION public.start_application_review(p_application_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_application public.applications;
begin
  if not (select private.operator_can('credit')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  select * into v_application from public.applications where id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status <> 'submitted' then
    raise exception 'application is not waiting for review' using errcode = '22023';
  end if;
  update public.applications set status = 'in_review', updated_at = now() where id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type)
  values (v_application.store_id, p_application_id, (select auth.uid()), 'application.review_started');
end;
$function$
;
