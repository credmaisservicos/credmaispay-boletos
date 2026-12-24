CREATE OR REPLACE FUNCTION private.notify_platform_tariff_release(p_release private.platform_tariff_releases) RETURNS void
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  insert into public.user_notifications(user_id,store_id,event_type,href,details)
  select owners.user_id,s.id,'fee.tariff_scheduled','/loja/mensalidade',jsonb_build_object(
    'approval_id',p_release.approval_id,'effective_on',p_release.effective_on,'store',s.name,
    'commission_from',fees.commission_before,'commission_to',fees.commission_after,
    'monthly_from',fees.monthly_before,'monthly_to',fees.monthly_after,
    'setup_from',fees.setup_before,'setup_to',fees.setup_after,
    'block_days_from',p_release.previous_values->'setup_block_days','block_days_to',p_release.next_values->'setup_block_days')
  from public.stores s
  cross join lateral (select
    coalesce(s.commission_rate_bps,(p_release.previous_values->>'commission_rate_bps')::integer) as commission_before,
    coalesce(s.commission_rate_bps,(p_release.next_values->>'commission_rate_bps')::integer) as commission_after,
    coalesce(s.monthly_fee_cents,(p_release.previous_values->>'monthly_fee_cents')::bigint) as monthly_before,
    coalesce(s.monthly_fee_cents,(p_release.next_values->>'monthly_fee_cents')::bigint) as monthly_after,
    coalesce(s.setup_fee_cents,(p_release.previous_values->>'setup_fee_cents')::bigint) as setup_before,
    coalesce(s.setup_fee_cents,(p_release.next_values->>'setup_fee_cents')::bigint) as setup_after
  ) fees
  cross join lateral (
    select m.user_id from public.user_memberships m where m.active and m.role='store_admin'
      and (m.store_id=s.id or exists(select 1 from public.stores parent where parent.id=s.parent_store_id and parent.id=m.store_id and parent.active))
    union
    select l.user_id from public.store_branch_access l join public.user_memberships m on m.user_id=l.user_id
    where l.store_id=s.id and l.role='store_admin' and m.active and m.role in ('store_admin','store_staff')
  ) owners
  where s.active and ((fees.commission_before,fees.monthly_before,fees.setup_before)
    is distinct from (fees.commission_after,fees.monthly_after,fees.setup_after)
    or p_release.previous_values->'setup_block_days' is distinct from p_release.next_values->'setup_block_days');
$$;
