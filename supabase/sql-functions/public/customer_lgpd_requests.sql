CREATE OR REPLACE FUNCTION public.customer_lgpd_requests(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'status', r.status, 'created_at', r.created_at,
      'due_on', r.due_on, 'resolved_at', r.resolved_at, 'resolution', r.resolution) order by r.created_at desc)
    from public.lgpd_requests r where r.cpf = v_cpf), '[]'::jsonb);
end $$;
