CREATE OR REPLACE FUNCTION public.configure_operator_provision(p_expected_version bigint, p_rates integer[]) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_current private.operator_provision_versions;
  v_next bigint;
begin
  perform private.require_settings_confirmation();
  if p_expected_version is null or p_expected_version<1 or p_rates is null or array_ndims(p_rates)<>1 or array_lower(p_rates,1)<>1
    or cardinality(p_rates)<>5 or array_position(p_rates,null) is not null or not (0<=all(p_rates) and 10000>=all(p_rates)) then
    raise exception 'invalid provision assumptions' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('operator-provision-policy',0));
  select * into strict v_current from private.operator_provision_versions order by version desc limit 1;
  if p_rates=v_current.rates_bps then return 'unchanged'; end if;
  if p_expected_version<>v_current.version then return 'changed'; end if;
  insert into private.operator_provision_versions(rates_bps,changed_by) values(p_rates,(select auth.uid())) returning version into v_next;
  insert into public.audit_events(actor_id,event_type,details) values((select auth.uid()),'operator_provision.configured',
    jsonb_build_object('version',v_next,'before',v_current.rates_bps,'after',p_rates));
  return 'saved';
end;
$$;
