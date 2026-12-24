CREATE OR REPLACE FUNCTION public.customer_notices_list(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'details', n.details, 'created_at', n.created_at) order by n.created_at desc)
    from (select * from public.customer_notices where cpf = v_cpf order by created_at desc limit 30) n), '[]'::jsonb);
end; $$;
