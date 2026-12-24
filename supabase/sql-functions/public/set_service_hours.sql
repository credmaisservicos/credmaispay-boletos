CREATE OR REPLACE FUNCTION public.set_service_hours(p_start integer, p_end integer, p_days integer[], p_require_mfa boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode='42501'; end if;
  if p_start not between 0 and 23 or p_end not between 1 and 24 or p_end<=p_start or cardinality(coalesce(p_days,'{}'))>7 then
    raise exception 'invalid hours' using errcode='22023';
  end if;
  update public.platform_settings set hours_start=p_start,hours_end=p_end,hours_days=p_days::smallint[],
    updated_by=(select auth.uid()),updated_at=now() where singleton;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values (null,(select auth.uid()),'platform.hours_changed',jsonb_build_object('start',p_start,'end',p_end,'require_mfa',true));
end;
$$;
