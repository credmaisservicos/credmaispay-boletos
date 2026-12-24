CREATE OR REPLACE FUNCTION public.customer_announcements_list(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'body', a.body, 'tone', a.tone, 'visible_from', a.visible_from) order by a.visible_from desc)
    from (select * from public.customer_announcements where visible_from <= now() and (visible_until is null or visible_until > now()) order by visible_from desc limit 20) a), '[]'::jsonb);
end; $$;
