begin;

alter table public.applications
  add column proposed_payment_frequency text not null default 'monthly'
    check (proposed_payment_frequency in ('monthly', 'weekly', 'fortnightly'));

grant update (proposed_payment_frequency) on public.applications to authenticated;

alter table public.application_decisions
  add column approved_payment_frequency text
    check (approved_payment_frequency is null or approved_payment_frequency in ('monthly', 'weekly', 'fortnightly')),
  add column pricing_version smallint not null default 0 check (pricing_version in (0, 1));

update public.application_decisions
set approved_payment_frequency = 'monthly'
where action = 'approved' and approved_payment_frequency is null;

alter table public.application_decisions drop constraint approval_has_terms;
alter table public.application_decisions add constraint approval_has_terms check (
  action <> 'approved' or (
    approved_sale_amount_cents is not null and approved_entry_cents is not null
    and approved_installment_count is not null and approved_installment_cents is not null
    and approved_addon_rate_bps is not null and approved_total_installments_cents is not null
    and approved_payment_frequency is not null and valid_until is not null
    and approved_entry_cents < approved_sale_amount_cents
    and (
      (pricing_version = 0 and approved_total_installments_cents =
        (approved_sale_amount_cents - approved_entry_cents)
          + round((approved_sale_amount_cents - approved_entry_cents)::numeric * approved_addon_rate_bps / 10000)::bigint)
      or
      (pricing_version = 1 and approved_total_installments_cents =
        (approved_sale_amount_cents - approved_entry_cents)
          + approved_installment_count::bigint * round(approved_sale_amount_cents::numeric * approved_addon_rate_bps / 10000)::bigint)
    )
    and approved_installment_cents = ceil(approved_total_installments_cents::numeric / approved_installment_count)::bigint
  )
);

alter table public.sales
  add column payment_frequency text not null default 'monthly'
    check (payment_frequency in ('monthly', 'weekly', 'fortnightly')),
  add column pricing_version smallint not null default 0 check (pricing_version in (0, 1));

alter table public.sales add constraint sales_pricing_terms check (
  pricing_version = 0 or (
    installment_cents = ceil(total_installments_cents::numeric / installment_count)::bigint
    and total_installments_cents = (sale_amount_cents - entry_cents)
      + installment_count::bigint * round(sale_amount_cents::numeric * addon_rate_bps / 10000)::bigint
  )
);

alter table public.platform_settings
  add column default_weekly_rate_bps integer not null default 999 check (default_weekly_rate_bps between 0 and 10000),
  add column default_fortnightly_rate_bps integer not null default 899 check (default_fortnightly_rate_bps between 0 and 10000);

alter table public.platform_settings alter column default_addon_rate_bps set default 1299;
update public.platform_settings set default_addon_rate_bps = 1299
where singleton and default_addon_rate_bps = 0;

drop policy if exists platform_settings_store_read on public.platform_settings;
create policy platform_settings_store_read on public.platform_settings for select to authenticated
  using ((select private.current_store_id()) is not null);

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
  v_application public.applications;
  v_status text;
  v_total_installments_cents bigint;
  v_installment_cents bigint;
begin
  if not (select private.is_operator()) then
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
    or p_valid_until is null or p_valid_until < current_date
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
$$;

create or replace function public.complete_sale(p_application_id uuid, p_first_due_on date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.applications;
  v_decision public.application_decisions;
  v_sale_id uuid;
  v_regular_installment_cents bigint;
  v_cent_remainder bigint;
begin
  if (select private.current_store_id()) is null then
    raise exception 'store access required' using errcode = '42501';
  end if;
  select * into v_application from public.applications
  where id = p_application_id and store_id = (select private.current_store_id())
  for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status <> 'approved' then
    raise exception 'application is not approved' using errcode = '22023';
  end if;

  select * into v_decision from public.application_decisions
  where application_id = p_application_id and action = 'approved'
  order by created_at desc limit 1;
  if not found or v_decision.valid_until < current_date then
    raise exception 'approval is missing or expired' using errcode = '22023';
  end if;
  if p_first_due_on < current_date then
    raise exception 'first due date cannot be in the past' using errcode = '22023';
  end if;

  v_regular_installment_cents := v_decision.approved_total_installments_cents / v_decision.approved_installment_count;
  v_cent_remainder := mod(v_decision.approved_total_installments_cents, v_decision.approved_installment_count);

  insert into public.sales (store_id, application_id, sale_amount_cents, entry_cents, installment_count,
    installment_cents, payment_frequency, addon_rate_bps, total_installments_cents, pricing_version, created_by)
  values (v_application.store_id, p_application_id, v_decision.approved_sale_amount_cents,
    v_decision.approved_entry_cents, v_decision.approved_installment_count,
    v_decision.approved_installment_cents, v_decision.approved_payment_frequency,
    v_decision.approved_addon_rate_bps, v_decision.approved_total_installments_cents,
    v_decision.pricing_version, (select auth.uid()))
  returning id into v_sale_id;

  insert into public.installments (store_id, sale_id, installment_number, due_on, amount_cents)
  select v_application.store_id, v_sale_id, n,
    case v_decision.approved_payment_frequency
      when 'monthly' then (
        date_trunc('month', p_first_due_on)::date
        + make_interval(months => n - 1)
        + (least(
          extract(day from p_first_due_on)::integer,
          extract(day from (date_trunc('month', p_first_due_on)::date + make_interval(months => n) - interval '1 day'))::integer
        ) - 1)
      )::date
      when 'weekly' then p_first_due_on + ((n - 1) * 7)
      else p_first_due_on + ((n - 1) * 15)
    end,
    v_regular_installment_cents + case when n <= v_cent_remainder then 1 else 0 end
  from generate_series(1, v_decision.approved_installment_count) as series(n);

  insert into public.notification_jobs (store_id, installment_id, channel, scheduled_on)
  select i.store_id, i.id, channel, i.due_on
  from public.installments i
  cross join (values ('email'), ('whatsapp')) as channels(channel)
  where i.sale_id = v_sale_id;

  update public.applications set status = 'sale_completed', updated_at = now() where id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_application.store_id, p_application_id, (select auth.uid()), 'sale.completed',
    jsonb_build_object('payment_frequency', v_decision.approved_payment_frequency, 'pricing_version', v_decision.pricing_version));
  return v_sale_id;
end;
$$;

create function public.set_default_payment_rates(
  p_monthly_rate_bps integer,
  p_weekly_rate_bps integer,
  p_fortnightly_rate_bps integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_operator()) then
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
$$;

revoke all on function public.set_default_payment_rates(integer, integer, integer) from public;
grant execute on function public.set_default_payment_rates(integer, integer, integer) to authenticated;

commit;
