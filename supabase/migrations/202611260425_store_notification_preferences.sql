create function private.store_notice_channel_supported(p_kind text,p_channel text)
returns boolean language sql immutable set search_path='' as $$
  select coalesce((p_kind,p_channel) in (
    ('credit_approved','push'),('credit_rejected','push'),('credit_needs_information','push'),
    ('payout_completed','push'),('setup_block_warning','push'),('setup_block_warning','email'),('monthly_summary','email')
  ),false)
$$;

-- No row preserves the delivery defaults. Each row disables one optional channel for one account and unit.
create table private.disabled_store_notification_channels (
  store_id uuid not null references public.stores(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  channel text not null,
  primary key (store_id,user_id,kind,channel),
  check (private.store_notice_channel_supported(kind,channel))
);
create index disabled_store_notification_channels_user_idx on private.disabled_store_notification_channels(user_id);
alter table private.disabled_store_notification_channels enable row level security;
create policy disabled_store_notification_channels_self on private.disabled_store_notification_channels for select to authenticated
  using (store_id=(select private.current_store_id()) and user_id=(select auth.uid()));
revoke all on private.disabled_store_notification_channels from public,anon,authenticated,service_role;
revoke all on function private.store_notice_channel_supported(text,text) from public,anon,authenticated,service_role;

create function public.store_notification_preferences()
returns table (kind text,channel text)
language sql stable security definer set search_path='' as $$
  select p.kind,p.channel from private.disabled_store_notification_channels p
  where p.store_id=(select private.current_store_id()) and p.user_id=(select auth.uid())
$$;

create function public.set_store_notification_preference(p_expected_store_id uuid,p_kind text,p_channel text,p_enabled boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_unit uuid:=(select private.current_store_id()); v_user uuid:=(select auth.uid());
begin
  if v_unit is null or v_user is null or v_unit is distinct from p_expected_store_id or public.store_access_terms_required() then
    raise exception 'active unit required' using errcode='42501';
  end if;
  if p_enabled is null or not private.store_notice_channel_supported(p_kind,p_channel) then
    raise exception 'unsupported notice channel' using errcode='22023';
  end if;
  if (p_kind in ('monthly_summary','setup_block_warning') and not private.is_store_admin())
    or (left(p_kind,7)='credit_' and not private.store_can('propostas_ler'))
    or (p_kind='payout_completed' and not private.store_can('repasses_ler')) then
    raise exception 'notice not available for this role' using errcode='42501';
  end if;
  if p_enabled then
    delete from private.disabled_store_notification_channels p
    where p.store_id=v_unit and p.user_id=v_user and p.kind=p_kind and p.channel=p_channel;
  else
    insert into private.disabled_store_notification_channels(store_id,user_id,kind,channel)
    values(v_unit,v_user,p_kind,p_channel) on conflict do nothing;
  end if;
  return true;
end $$;

-- Intersect preferences with the eligible recipients already selected by the producer.
create function public.store_notification_recipients(p_store_id uuid,p_kind text,p_channel text,p_user_ids uuid[])
returns uuid[] language plpgsql stable security definer set search_path='' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_store_id is null or not private.store_notice_channel_supported(p_kind,p_channel) then
    raise exception 'unsupported notice channel or unit' using errcode='22023';
  end if;
  return array(select distinct u.user_id from unnest(p_user_ids) as u(user_id)
    where u.user_id is not null and not exists(select 1 from private.disabled_store_notification_channels p
      where p.store_id=p_store_id and p.user_id=u.user_id and p.kind=p_kind and p.channel=p_channel));
end $$;

revoke all on function public.store_notification_preferences(),public.set_store_notification_preference(uuid,text,text,boolean),
  public.store_notification_recipients(uuid,text,text,uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.store_notification_preferences(),public.set_store_notification_preference(uuid,text,text,boolean) to authenticated;
grant execute on function public.store_notification_recipients(uuid,text,text,uuid[]) to service_role;

-- Keep the existing bounded reservation and operator report. Apply the optional store e-mail setting at claim time.
create or replace function public.claim_monthly_report_batch(p_enqueue_month date,p_limit integer)
returns table (delivery_id uuid,delivery_token uuid,payload jsonb)
language plpgsql security definer set search_path='' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_enqueue_month is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('monthly-deliveries:' || p_enqueue_month,0));
    if not exists (select 1 from public.operational_deliveries d where d.delivery_key = 'monthly:operator:' || p_enqueue_month)
      and not exists (select 1 from public.monthly_reports_sent m where m.scope = 'operator' and m.month = p_enqueue_month) then
      perform public.ensure_monthly_deliveries(p_enqueue_month);
    end if;
  end if;
  return query with candidates as (
    select d.id from public.operational_deliveries d
    where d.kind = 'monthly' and (d.status = 'pending' or (d.status = 'failed' and d.attempts < 5)) and d.retry_after <= now()
      and (d.store_id is null or exists (select 1 from public.stores s where s.id = d.store_id and s.active and s.slug not like 'loja-teste-qa-%'))
      and not exists (select 1 from public.monthly_reports_sent m where m.scope = d.scope and m.month = d.report_month)
    order by d.retry_after,d.created_at,d.id
    limit least(greatest(coalesce(p_limit,8),1),12) for update of d skip locked
  ), claimed as (
    update public.operational_deliveries d set status = 'reserved', claim_token = gen_random_uuid(),
      attempts = d.attempts + 1, error_code = null, channel_outcomes = '{}'::jsonb, updated_at = now()
    from candidates c where c.id = d.id
    returning d.id,d.claim_token,d.report_month,d.store_id,d.retry_after,d.created_at
  )
  select d.id,d.claim_token,jsonb_build_object('month',d.report_month,'store_id',d.store_id,'store_name',s.name,
    'emails', array(select distinct u.email from public.user_memberships m join auth.users u on u.id = m.user_id
      where m.active and ((d.store_id is null and m.role = 'operator') or (m.store_id = d.store_id and m.role = 'store_admin'))
        and nullif(trim(u.email),'') is not null and u.email !~* '^qa-.*@example\.com$'
        and not exists(select 1 from private.disabled_store_notification_channels p
          where p.store_id=d.store_id and p.user_id=m.user_id and p.kind='monthly_summary' and p.channel='email')
      order by u.email))
  from claimed d left join public.stores s on s.id = d.store_id
  order by d.retry_after,d.created_at,d.id;
end $$;
