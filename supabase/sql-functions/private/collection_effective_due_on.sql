CREATE OR REPLACE FUNCTION private.collection_effective_due_on(p_due_on date) RETURNS date
    LANGUAGE plpgsql STABLE STRICT
    SET search_path TO ''
    AS $$
declare v_day date:=p_due_on;
begin
  while isfinite(v_day) and (extract(isodow from v_day)>=6 or exists(select 1 from public.holidays h where h.day=v_day)) loop
    v_day:=v_day+1;
  end loop;
  return v_day;
end;
$$;
