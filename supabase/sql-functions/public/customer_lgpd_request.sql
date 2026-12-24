CREATE OR REPLACE FUNCTION public.customer_lgpd_request(p_token text, p_kind text, p_note text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token); v_store uuid; v_name text;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_kind is null or p_kind not in ('exclusao', 'acesso', 'correcao', 'revogacao') or length(coalesce(p_note, '')) > 2000 then return 'invalid'; end if;
  if exists (select 1 from public.lgpd_requests where cpf = v_cpf and kind = p_kind and status = 'open') then return 'exists'; end if;
  if (select count(*) from public.lgpd_requests where cpf = v_cpf and created_at > now() - interval '1 day') >= 5 then return 'too_many'; end if;
  insert into public.lgpd_requests (cpf, kind, channel, note, source) values (v_cpf, p_kind, 'app do cliente', nullif(trim(coalesce(p_note, '')), ''), 'cliente');
  select store_id, full_name into v_store, v_name from public.customers where cpf = v_cpf order by updated_at desc limit 1;
  insert into public.user_notifications (user_id, store_id, event_type, href, details)
  select m.user_id, v_store, 'lgpd.request', '/operador/lgpd', jsonb_build_object('kind', p_kind, 'name', v_name)
  from public.user_memberships m where m.role = 'operator' and m.active;
  return 'ok';
end $$;
