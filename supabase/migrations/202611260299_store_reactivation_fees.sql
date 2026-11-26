-- Both activation entry points update stores.active. Restart recurring billing from the reactivation day.
create function private.restart_monthly_fees_after_reactivation()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.monthly_fee_since:=greatest(new.monthly_fee_since,(now() at time zone 'America/Sao_Paulo')::date);
  return new;
end;
$$;
revoke all on function private.restart_monthly_fees_after_reactivation() from public,anon,authenticated;
create trigger store_reactivation_monthly_fees before update of active on public.stores
for each row when (not old.active and new.active) execute function private.restart_monthly_fees_after_reactivation();

-- Show previously generated fees only when an inactive interval can be established from audit history.
create function public.operator_inactive_monthly_fees(p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if p_page is null or p_page not between 1 and 1000000 then
    raise exception 'invalid page' using errcode='22023';
  end if;
  with changes as (
    select e.store_id,(e.details->>'active')::boolean active,
      (e.created_at at time zone 'America/Sao_Paulo')::date inactive_from,
      (lead(e.created_at) over (partition by e.store_id order by e.created_at,e.id) at time zone 'America/Sao_Paulo')::date inactive_until
    from public.audit_events e
    where e.event_type='store.status_changed' and e.store_id is not null and jsonb_typeof(e.details->'active')='boolean'
  ), matching as materialized (
    select f.id,f.store_id,st.name store_name,f.status,f.reference_month,f.amount_cents,c.inactive_from,c.inactive_until
    from changes c
    join public.store_fees f on f.store_id=c.store_id and f.kind='monthly' and f.status in ('open','paid')
      and f.reference_month>=c.inactive_from and (c.inactive_until is null or f.reference_month<c.inactive_until)
    join public.stores st on st.id=f.store_id
    where not c.active and (c.inactive_until is not null or not st.active)
  ), items as (
    select * from matching order by reference_month desc,id limit 40 offset (p_page-1)*40
  )
  select jsonb_build_object('count',(select count(*) from matching),
    'items',coalesce((select jsonb_agg(to_jsonb(i) order by reference_month desc,id) from items i),'[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;
revoke all on function public.operator_inactive_monthly_fees(integer) from public,anon;
grant execute on function public.operator_inactive_monthly_fees(integer) to authenticated;
