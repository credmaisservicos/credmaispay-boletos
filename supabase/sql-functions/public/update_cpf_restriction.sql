CREATE OR REPLACE FUNCTION public.update_cpf_restriction(p_id uuid, p_category text, p_reason text, p_expires_on date) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if coalesce(p_category, '') not in ('golpe', 'fraude', 'inadimplencia', 'outro') or length(trim(coalesce(p_reason, ''))) not between 5 and 500
     or (p_expires_on is not null and p_expires_on <= (now() at time zone 'America/Sao_Paulo')::date) then
    raise exception 'invalid restriction' using errcode = '22023';
  end if;
  update public.cpf_restrictions set category = p_category, reason = trim(p_reason), expires_on = p_expires_on where id = p_id and removed_at is null;
  if not found then raise exception 'restriction not found' using errcode = 'P0002'; end if;
end$$;
