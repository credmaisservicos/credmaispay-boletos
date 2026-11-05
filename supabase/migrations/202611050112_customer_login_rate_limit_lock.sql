-- Serialize code and magic-link issuance per CPF so the combined hourly limit cannot race.
create or replace function public.start_customer_login(p_cpf text, p_code_hash text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text := regexp_replace(coalesce(p_cpf, ''), '[^0-9]', '', 'g');
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if v_cpf !~ '^[0-9]{11}$' or coalesce(p_code_hash, '') !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
  perform pg_advisory_xact_lock(hashtext('customer_login:' || v_cpf));
  if (select count(*) from public.customer_login_codes where cpf = v_cpf and created_at > now() - interval '1 hour')
     + (select count(*) from public.customer_login_links where cpf = v_cpf and created_at > now() - interval '1 hour') >= 5 then return 'too_many'; end if;
  insert into public.customer_login_codes (cpf, code_hash) values (v_cpf, p_code_hash);
  return 'ok';
end; $$;

create or replace function public.start_customer_login_link(p_cpf text, p_token_hash text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text := regexp_replace(coalesce(p_cpf, ''), '[^0-9]', '', 'g');
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if v_cpf !~ '^[0-9]{11}$' or coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
  perform pg_advisory_xact_lock(hashtext('customer_login:' || v_cpf));
  if (select count(*) from public.customer_login_codes where cpf = v_cpf and created_at > now() - interval '1 hour')
     + (select count(*) from public.customer_login_links where cpf = v_cpf and created_at > now() - interval '1 hour') >= 5 then return 'too_many'; end if;
  insert into public.customer_login_links (cpf, token_hash) values (v_cpf, p_token_hash);
  return 'ok';
end; $$;

revoke all on function public.start_customer_login(text, text), public.start_customer_login_link(text, text) from public, anon, authenticated;
grant execute on function public.start_customer_login(text, text), public.start_customer_login_link(text, text) to service_role;
