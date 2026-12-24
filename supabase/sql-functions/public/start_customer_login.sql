CREATE OR REPLACE FUNCTION public.start_customer_login(p_cpf text, p_code_hash text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_cpf text:=regexp_replace(coalesce(p_cpf,''),'[^0-9]','','g');
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if v_cpf !~ '^[0-9]{11}$' or coalesce(p_code_hash,'') !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
  perform pg_advisory_xact_lock(hashtext('customer_login:'||v_cpf));
  if private.customer_code_daily_locked(v_cpf) then return 'locked_daily'; end if;
  if (select count(*) from public.customer_login_codes where cpf=v_cpf and created_at>now()-interval '1 hour')
    + (select count(*) from public.customer_login_links where cpf=v_cpf and created_at>now()-interval '1 hour')>=5 then return 'too_many'; end if;
  insert into public.customer_login_codes(cpf,code_hash) values(v_cpf,p_code_hash);
  return 'ok';
end;
$_$;
