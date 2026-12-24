CREATE OR REPLACE FUNCTION public.notify_idle_store_onboarding() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store record; v_count integer:=0;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('idle_store_onboarding',0)) then return 0; end if;
  if not exists(select 1 from public.user_memberships m where m.role='operator' and m.active and m.operator_role='admin') then return 0; end if;
  for v_store in
    select s.id,s.name,progress.last_progress_at
    from public.stores s cross join lateral private.store_onboarding_progress(s.id) progress
    where s.active and s.created_at<=now()-interval '7 days' and progress.first_sale_at is null
      and progress.last_progress_at<=now()-interval '7 days'
      and not exists (
        select 1 from public.audit_events e where e.store_id=s.id and e.event_type='store.onboarding_idle'
          and e.details->'last_progress_at'=to_jsonb(progress.last_progress_at)
      )
    order by progress.last_progress_at,s.id limit 100
  loop
    perform private.notify_operator_admins(v_store.id,null,null,'store.onboarding_idle',
      '/operador/lojas/'||v_store.id||'?aba=config',jsonb_build_object('store',v_store.name));
    insert into public.audit_events(store_id,event_type,details)
    values(v_store.id,'store.onboarding_idle',jsonb_build_object('last_progress_at',v_store.last_progress_at));
    v_count:=v_count+1;
  end loop;
  return v_count;
end;
$$;
