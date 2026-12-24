CREATE OR REPLACE FUNCTION public.customer_passkeys_list(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'device_name', device_name, 'created_at', created_at, 'last_used_at', last_used_at) order by created_at)
    from public.customer_passkeys where cpf = v_cpf), '[]'::jsonb);
end; $$;
