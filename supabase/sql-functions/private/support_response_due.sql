CREATE OR REPLACE FUNCTION private.support_response_due(p_since timestamp with time zone, p_priority text) RETURNS timestamp with time zone
    LANGUAGE plpgsql STABLE STRICT
    SET search_path TO ''
    AS $$
declare v_due timestamp;
begin
  if p_priority='critica' then return p_since+interval '1 hour'; end if;
  if p_priority='alta' then return p_since+interval '4 hours'; end if;
  v_due:=(p_since at time zone 'America/Sao_Paulo')+interval '1 day';
  while extract(isodow from v_due)>5 or exists(select 1 from public.holidays h where h.day=v_due::date) loop
    v_due:=v_due+interval '1 day';
  end loop;
  return v_due at time zone 'America/Sao_Paulo';
end;
$$;
