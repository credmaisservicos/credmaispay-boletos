CREATE OR REPLACE FUNCTION public.verify_customer_login(p_cpf text, p_code_hash text, p_token_hash text, p_user_agent text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_cpf text:=regexp_replace(coalesce(p_cpf,''),'[^0-9]','','g');
  v_code public.customer_login_codes;
  v_failures integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if v_cpf !~ '^[0-9]{11}$' then return 'wrong_code'; end if;
  perform pg_advisory_xact_lock(hashtext('customer_login:'||v_cpf));
  if private.customer_code_daily_locked(v_cpf) then return 'locked_daily'; end if;
  select * into v_code from public.customer_login_codes where cpf=v_cpf and used_at is null order by created_at desc,id desc limit 1 for update;
  if not found or v_code.expires_at<=now() then return 'expired'; end if;
  if v_code.attempts>=5 then return 'locked'; end if;
  if v_code.code_hash is distinct from p_code_hash then
    update public.customer_login_codes set attempts=attempts+1,failed_attempts_at=array_append(failed_attempts_at,now()) where id=v_code.id;
    select count(*) into v_failures from public.customer_login_codes c cross join lateral unnest(c.failed_attempts_at) failure
    where c.cpf=v_cpf and c.created_at>now()-interval '2 days' and failure>now()-interval '24 hours';
    if v_failures>=15 then
      update public.customer_login_codes set daily_locked_until=now()+interval '24 hours' where id=v_code.id;
      return 'locked_daily_notice';
    end if;
    return 'wrong_code';
  end if;
  update public.customer_login_codes set used_at=now() where id=v_code.id;
  insert into public.customer_sessions(cpf,token_hash,user_agent) values(v_cpf,p_token_hash,left(p_user_agent,300));
  return 'ok';
end;
$_$;
