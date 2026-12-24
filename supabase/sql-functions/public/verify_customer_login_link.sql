CREATE OR REPLACE FUNCTION public.verify_customer_login_link(p_link_hash text, p_token_hash text, p_user_agent text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_link public.customer_login_links;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_link from public.customer_login_links where token_hash = coalesce(p_link_hash, '') for update;
  if not found then return 'invalid'; end if;
  if v_link.used_at is not null then return 'used'; end if;
  if v_link.expires_at < now() then return 'expired'; end if;
  update public.customer_login_links set used_at = now() where id = v_link.id;
  insert into public.customer_sessions (cpf, token_hash, user_agent) values (v_link.cpf, p_token_hash, left(coalesce(p_user_agent, ''), 300));
  return 'ok';
end; $$;
