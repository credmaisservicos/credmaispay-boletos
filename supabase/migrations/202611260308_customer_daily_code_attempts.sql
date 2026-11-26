alter table public.customer_login_codes
  add column failed_attempts_at timestamptz[] not null default '{}',
  add column daily_locked_until timestamptz;

create function private.customer_code_daily_locked(p_cpf text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.customer_login_codes where cpf=p_cpf and created_at>now()-interval '2 days' and daily_locked_until>now());
$$;
revoke all on function private.customer_code_daily_locked(text) from public,anon,authenticated,service_role;

create or replace function public.start_customer_login(p_cpf text,p_code_hash text)
returns text language plpgsql security definer set search_path='' as $$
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
$$;

create or replace function public.verify_customer_login(p_cpf text,p_code_hash text,p_token_hash text,p_user_agent text)
returns text language plpgsql security definer set search_path='' as $$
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
$$;
