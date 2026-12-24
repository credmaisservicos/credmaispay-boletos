CREATE OR REPLACE FUNCTION public.record_access_review(p_area text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
