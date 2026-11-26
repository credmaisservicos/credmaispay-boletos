select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare v_cpf text:='19100000227'; v_result text;
begin
  for issued in 1..3 loop
    if public.start_customer_login(v_cpf,repeat('a',64))<>'ok' then raise exception 'unexpected code issuance limit'; end if;
    -- Separate timestamps make the new code the latest even within this test transaction.
    update public.customer_login_codes set created_at=now()-make_interval(secs=>3-issued)
    where cpf=v_cpf and created_at=now() and attempts=0;
    for attempted in 1..5 loop
      v_result:=public.verify_customer_login(v_cpf,repeat('b',64),repeat('c',64),'QA');
      if v_result is distinct from (case when issued=3 and attempted=5 then 'locked_daily_notice' else 'wrong_code' end) then
        raise exception 'wrong aggregate threshold: code %, attempt %, result %',issued,attempted,v_result;
      end if;
    end loop;
  end loop;
  if public.verify_customer_login(v_cpf,repeat('a',64),repeat('c',64),'QA')<>'locked_daily'
    or public.start_customer_login(v_cpf,repeat('a',64))<>'locked_daily' then
    raise exception 'verification and code issuance must stay locked without a second notice';
  end if;
  if public.start_customer_login('19100000308',repeat('d',64))<>'ok' then raise exception 'lock leaked across identities'; end if;
end;
$$;
reset role;
update public.customer_login_codes set daily_locked_until=now()-interval '1 second',created_at=created_at-interval '24 hours',
  expires_at=expires_at-interval '24 hours',failed_attempts_at=array[now()-interval '25 hours'] where cpf='19100000227';
set local role service_role;
do $$
begin
  if public.start_customer_login('19100000227',repeat('a',64))<>'ok'
    or public.verify_customer_login('19100000227',repeat('a',64),repeat('c',64),'QA')<>'ok' then
    raise exception 'a correct code was not accepted after the daily lock elapsed';
  end if;
end;
$$;
reset role;
