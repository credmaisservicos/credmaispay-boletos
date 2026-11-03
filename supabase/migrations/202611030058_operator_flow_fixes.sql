-- Operator panel fixes:
-- 1. Taking an application records who is analysing it; only that analyst (or an admin) can decide it.
-- 2. Agreement proposals: total and installment are computed in the database, not taken from the browser, and the
--    agreement created from an accepted proposal charges the late fees of the proposal day, so the customer pays
--    exactly what they accepted.
-- 3. Customer list aggregated by CPF in the database (the API returns at most 1000 rows, the old list was cut).

-- 1 ---------------------------------------------------------------------------------------------------------------
create or replace function public.start_application_review(p_application_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.applications;
  v_assignee uuid;
begin
  if not (select private.operator_can('credit')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  select * into v_application from public.applications where id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status <> 'submitted' then
    raise exception 'application is not waiting for review' using errcode = '22023';
  end if;
  select user_id into v_assignee from public.application_assignments where application_id = p_application_id;
  if v_assignee is not null and v_assignee <> (select auth.uid()) and not (select private.operator_can('settings')) then
    raise exception 'assigned to another operator' using errcode = '42501';
  end if;
  update public.applications set status = 'in_review', updated_at = now() where id = p_application_id;
  insert into public.application_assignments (application_id, store_id, user_id, assigned_by)
  values (p_application_id, v_application.store_id, (select auth.uid()), (select auth.uid()))
  on conflict (application_id) do update set user_id = excluded.user_id, assigned_by = excluded.assigned_by, assigned_at = now();
  insert into public.audit_events (store_id, application_id, actor_id, event_type)
  values (v_application.store_id, p_application_id, (select auth.uid()), 'application.review_started');
end;
$$;

create or replace function public.review_application(
  p_application_id uuid,
  p_action text,
  p_reason text default null,
  p_approved_sale_amount_cents bigint default null,
  p_approved_entry_cents bigint default null,
  p_approved_installment_count integer default null,
  p_approved_addon_rate_bps integer default 0,
  p_valid_until date default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_assignee uuid;
begin
  if not (select private.operator_can('credit')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  -- Two analysts must not decide the same application; an admin can take over.
  select user_id into v_assignee from public.application_assignments where application_id = p_application_id;
  if v_assignee is not null and v_assignee <> (select auth.uid()) and not (select private.operator_can('settings')) then
    raise exception 'assigned to another operator' using errcode = '42501';
  end if;
  perform private.apply_decision(p_application_id, p_action, p_reason, p_approved_sale_amount_cents, p_approved_entry_cents,
    p_approved_installment_count, p_approved_addon_rate_bps, p_valid_until, (select auth.uid()), false);
end;
$$;

-- 2 ---------------------------------------------------------------------------------------------------------------
drop function public.create_agreement(uuid, uuid[], integer, bigint, integer, date, text);
create function public.create_agreement(
  p_sale_id uuid, p_installment_ids uuid[], p_discount_bps integer, p_entry_cents bigint, p_installment_count integer,
  p_first_due_on date, p_note text default null, p_charges_on date default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_charges_on date;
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
  -- Late fees as of p_charges_on (the day of an accepted proposal, at most 5 days ago); default today.
  v_charges_on := least(v_today, greatest(coalesce(p_charges_on, v_today), v_today - 5));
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
      private.late_charges_cents(v_item.amount_cents, v_item.due_on, v_charges_on),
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
$$;
revoke all on function public.create_agreement(uuid, uuid[], integer, bigint, integer, date, text, date) from public, anon;
grant execute on function public.create_agreement(uuid, uuid[], integer, bigint, integer, date, text, date) to authenticated, service_role;

-- Total and installment of the proposal come from the same rules as the agreement (p_total_cents and p_part_cents
-- are kept in the signature for the current callers and ignored).
create or replace function public.create_agreement_proposal(p_sale_id uuid, p_installment_ids uuid[], p_discount_bps integer, p_entry_cents bigint, p_installment_count integer, p_first_due_on date, p_total_cents bigint, p_part_cents bigint, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_id uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_original bigint;
  v_late bigint;
  v_total bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_installment_ids is null or cardinality(p_installment_ids) = 0 or p_discount_bps is null or p_discount_bps not between 0 and 10000
    or p_entry_cents is null or p_entry_cents < 0 or p_installment_count is null or p_installment_count not between 1 and 48
    or p_first_due_on is null or p_first_due_on < v_today or p_first_due_on > v_today + 90 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid agreement terms' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = p_sale_id and status = 'active';
  if not found then raise exception 'sale not active' using errcode = '22023'; end if;
  if (select count(*) from public.installments where id = any(p_installment_ids) and sale_id = v_sale.id and status not in ('paid', 'cancelled'))
    <> cardinality(p_installment_ids) then
    raise exception 'installments must be open and belong to the sale' using errcode = '22023';
  end if;
  select coalesce(sum(i.amount_cents), 0), coalesce(sum(private.late_charges_cents(i.amount_cents, i.due_on, v_today)), 0)
  into v_original, v_late
  from public.installments i where i.id = any(p_installment_ids);
  v_total := v_original + v_late - round(v_late::numeric * p_discount_bps / 10000)::bigint;
  if p_entry_cents >= v_total then raise exception 'entry must be lower than the total' using errcode = '22023'; end if;
  update public.agreement_proposals set status = 'expired' where sale_id = p_sale_id and status = 'pending';
  insert into public.agreement_proposals (sale_id, store_id, installment_ids, discount_bps, entry_cents, installment_count, first_due_on, total_cents, part_cents, note, created_by)
  values (p_sale_id, v_sale.store_id, p_installment_ids, p_discount_bps, p_entry_cents, p_installment_count, p_first_due_on, v_total,
    ceil((v_total - p_entry_cents)::numeric / p_installment_count)::bigint, nullif(trim(coalesce(p_note, '')), ''), (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.confirm_agreement_proposal(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_proposal public.agreement_proposals;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_proposal from public.agreement_proposals where id = p_id and status = 'accepted' for update;
  if not found then raise exception 'proposal not accepted' using errcode = '22023'; end if;
  perform public.create_agreement(v_proposal.sale_id, v_proposal.installment_ids, v_proposal.discount_bps, v_proposal.entry_cents,
    v_proposal.installment_count, greatest(v_proposal.first_due_on, (now() at time zone 'America/Sao_Paulo')::date),
    coalesce(v_proposal.note, 'Acordo aceito pelo cliente no app'), (v_proposal.created_at at time zone 'America/Sao_Paulo')::date);
  update public.agreement_proposals set status = 'done' where id = p_id;
end;
$$;

-- 3 ---------------------------------------------------------------------------------------------------------------
-- One row per CPF with balances and history, filtered and paged in the database. Returns jsonb (not a row set) so
-- the export can ask for more than the 1000-row API limit.
create or replace function public.operator_customer_list(p_search text, p_filter text, p_limit integer, p_offset integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_search text := nullif(trim(coalesce(p_search, '')), '');
  v_digits text := regexp_replace(coalesce(p_search, ''), '\D', '', 'g');
  v_result jsonb;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  with people as (
    select c.cpf,
      (array_agg(c.full_name order by c.created_at desc))[1] as name,
      (array_agg(c.phone order by c.created_at desc))[1] as phone,
      (array_agg(concat_ws('/', nullif(c.city, ''), nullif(c.state, '')) order by c.created_at desc))[1] as city,
      (array_agg(c.birth_date order by c.created_at desc) filter (where c.birth_date is not null))[1] as birth_date,
      array_agg(distinct c.store_id) as store_ids
    from public.customers c
    where v_search is null
      or c.full_name ilike '%' || v_search || '%'
      or (length(v_digits) >= 3 and (c.cpf like '%' || v_digits || '%' or regexp_replace(c.phone, '\D', '', 'g') like '%' || v_digits || '%'))
    group by c.cpf
  ), money as (
    select c.cpf,
      count(distinct s.id) filter (where s.status = 'active') as purchases,
      count(distinct s.id) filter (where s.status = 'paid') as paid_off,
      count(i.id) filter (where i.status = 'paid' and (i.paid_at at time zone 'America/Sao_Paulo')::date <= i.due_on) as on_time,
      coalesce(sum(i.amount_cents) filter (where i.status not in ('paid', 'cancelled')), 0) as open_cents,
      coalesce(sum(i.amount_cents) filter (where i.status not in ('paid', 'cancelled') and i.due_on < v_today), 0) as overdue_cents
    from public.customers c
    join public.applications a on a.customer_id = c.id and a.status = 'sale_completed'
    join public.sales s on s.application_id = a.id and s.status in ('active', 'paid')
    left join public.installments i on i.sale_id = s.id
    where c.cpf in (select cpf from people)
    group by c.cpf
  ), rows as (
    select p.*, coalesce(m.purchases, 0) as purchases, coalesce(m.paid_off, 0) as paid_off, coalesce(m.on_time, 0) as on_time,
      coalesce(m.open_cents, 0) as open_cents, coalesce(m.overdue_cents, 0) as overdue_cents
    from people p left join money m on m.cpf = p.cpf
  ), filtered as (
    select * from rows
    where case coalesce(p_filter, '')
      when 'ativos' then open_cents > 0
      when 'atraso' then overdue_cents > 0
      when 'aniversariantes' then extract(month from birth_date) = extract(month from v_today)
      when 'bons' then overdue_cents = 0 and (paid_off >= 1 or on_time >= 3)
      else true end
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'rows', coalesce((select jsonb_agg(to_jsonb(f) order by f.sort_day nulls last, f.name) from (
      select *, case when p_filter = 'aniversariantes' then extract(day from birth_date) end as sort_day
      from filtered order by sort_day nulls last, name limit least(greatest(coalesce(p_limit, 50), 1), 50000) offset greatest(coalesce(p_offset, 0), 0)
    ) f), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.operator_customer_list(text, text, integer, integer) from public, anon;
grant execute on function public.operator_customer_list(text, text, integer, integer) to authenticated;
