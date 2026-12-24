CREATE OR REPLACE FUNCTION public.expire_cpf_restrictions() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.cpf_restrictions set removed_at = now(), removed_reason = 'Restrição temporária vencida'
  where removed_at is null and expires_on is not null and expires_on < (now() at time zone 'America/Sao_Paulo')::date;
  get diagnostics v_count = row_count;
  return v_count;
end$$;
