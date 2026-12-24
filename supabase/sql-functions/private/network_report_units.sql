CREATE OR REPLACE FUNCTION private.network_report_units(p_from date, p_to date, p_store uuid) RETURNS uuid[]
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare v_units uuid[];
begin
  select array_agg(u.store_id) into v_units from private.network_units() u where p_store is null or u.store_id=p_store;
  if v_units is null then raise exception 'network administration required for this report' using errcode='42501'; end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
    or p_from<date '0001-01-01' or p_to>date '9999-12-31' or p_from>p_to or p_to-p_from>1830 then
    raise exception 'invalid report period' using errcode='22023';
  end if;
  return v_units;
end;
$$;
