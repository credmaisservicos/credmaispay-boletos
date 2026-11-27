create index audit_access_reviews_scope_idx on public.audit_events(store_id,created_at desc)
where event_type='security.access_reviewed';

create function private.access_review_scope(p_area text)
returns uuid language plpgsql stable security definer set search_path='' as $$
declare v_store uuid := (select private.current_store_id());
begin
  if p_area='operator' and (select private.operator_can('admin')) then return null; end if;
  if p_area='store' and v_store is not null and (select private.is_store_admin()) then return v_store; end if;
  raise exception 'access review requires an administrator' using errcode='42501';
end;
$$;
revoke all on function private.access_review_scope(text) from public,anon,authenticated;

create function public.access_review_status(p_area text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid := private.access_review_scope(p_area); v_last timestamptz;
begin
  select max(a.created_at) into v_last from public.audit_events a
  where a.event_type='security.access_reviewed' and a.store_id is not distinct from v_store;
  return jsonb_build_object('reviewed_at',v_last,'due_at',v_last+interval '90 days',
    'due',v_last is null or now()>=v_last+interval '90 days');
end;
$$;

create function public.record_access_review(p_area text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_store uuid := private.access_review_scope(p_area);
begin
  perform pg_advisory_xact_lock(hashtextextended('access-review:'||coalesce(v_store::text,'operator'),0));
  if exists(select 1 from public.audit_events a where a.event_type='security.access_reviewed'
    and a.store_id is not distinct from v_store and a.created_at >= now()-interval '1 minute') then return true; end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,(select auth.uid()),'security.access_reviewed',jsonb_build_object('area',p_area,'interval_days',90));
  return true;
end;
$$;
revoke all on function public.access_review_status(text),public.record_access_review(text) from public,anon;
grant execute on function public.access_review_status(text),public.record_access_review(text) to authenticated;
