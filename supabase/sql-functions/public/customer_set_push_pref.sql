CREATE OR REPLACE FUNCTION public.customer_set_push_pref(p_token text, p_days_before integer) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_days_before is null or p_days_before not in (1, 3, 7) then return 'invalid'; end if;
  insert into public.customer_push_preferences (cpf, days_before)
  values (v_cpf, p_days_before)
  on conflict (cpf) do update set days_before = excluded.days_before, updated_at = now();
  return 'ok';
end; $$;
