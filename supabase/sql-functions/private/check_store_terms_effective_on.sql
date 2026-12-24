CREATE OR REPLACE FUNCTION private.check_store_terms_effective_on(p_effective_on date) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare v_last date; v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  select max(effective_on) into v_last from public.store_terms_documents where kind='credenciamento';
  if p_effective_on is null or p_effective_on<v_today
    or (v_last is not null and (p_effective_on<=v_last or p_effective_on<v_today+private.store_terms_change_notice_days())) then
    raise exception 'invalid effective date' using errcode='22023';
  end if;
end;
$$;
