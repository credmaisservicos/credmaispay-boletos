CREATE OR REPLACE FUNCTION public.store_reporting_team(p_report text) RETURNS TABLE(user_id uuid, name text, email text, active boolean)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id()); v_all boolean := false;
begin
  if p_report='performance' then
    if v_store is null or not (select private.is_store_admin()) then raise exception 'admin required' using errcode='42501'; end if;
    return query select t.user_id,t.name,t.email,t.active from private.store_reporting_team(v_store) t order by t.name,t.user_id;
  elsif p_report='funnel' then
    v_store:=private.store_module_access('agenda_ler');
    if not (select private.store_can('propostas_ler')) then raise exception 'proposal access required' using errcode='42501'; end if;
    v_all:=(select private.store_can('financeiro')) and (select private.store_sees_all());
    return query select t.user_id,t.name,null::text,t.active from private.store_reporting_team(v_store) t
      where t.active and (v_all or t.user_id=(select auth.uid())) order by t.name,t.user_id;
  else
    raise exception 'unknown report' using errcode='22023';
  end if;
end;
$$;
