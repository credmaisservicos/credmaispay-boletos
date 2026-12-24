CREATE OR REPLACE FUNCTION public.start_customer_login_link(p_cpf text, p_token_hash text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_cpf text := regexp_replace(coalesce(p_cpf, ''), '[^0-9]', '', 'g');
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if v_cpf !~ '^[0-9]{11}$' or coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
  perform pg_advisory_xact_lock(hashtext('customer_login:' || v_cpf));
  if (select count(*) from public.customer_login_codes where cpf = v_cpf and created_at > now() - interval '1 hour')
     + (select count(*) from public.customer_login_links where cpf = v_cpf and created_at > now() - interval '1 hour') >= 5 then return 'too_many'; end if;
  insert into public.customer_login_links (cpf, token_hash) values (v_cpf, p_token_hash);
  return 'ok';
end; $_$;
