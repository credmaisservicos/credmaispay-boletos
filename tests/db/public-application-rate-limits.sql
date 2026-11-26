select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare v_ip text:=repeat('a',64); v_phone text:=repeat('b',64);
begin
  for attempt in 1..40 loop
    if public.consume_customer_login_origin(v_ip,'ficha')<>'ok' then raise exception 'public ficha IP allowance too low'; end if;
  end loop;
  if public.consume_customer_login_origin(v_ip,'ficha')<>'too_many' then raise exception '41st public ficha accepted'; end if;
  if public.consume_customer_login_origin(repeat('c',64),'ficha')<>'ok' then raise exception 'public ficha IPs are sharing a limit'; end if;
  for attempt in 1..3 loop
    if public.consume_customer_login_origin(v_phone,'ficha_phone')<>'ok' then raise exception 'phone allowance too low'; end if;
  end loop;
  if public.consume_customer_login_origin(v_phone,'ficha_phone')<>'too_many' then raise exception 'fourth confirmation to one phone accepted'; end if;
  if public.consume_customer_login_origin(v_phone,'message')<>'ok' then raise exception 'ficha confirmations blocked login messages'; end if;
end;
$$;
reset role;
update public.customer_login_origin_limits set window_started_at=now()-interval '24 hours'
where origin_hash=repeat('b',64) and scope='ficha_phone';
set local role service_role;
do $$
begin
  if public.consume_customer_login_origin(repeat('b',64),'ficha_phone')<>'ok' then raise exception 'phone confirmation window did not reset'; end if;
end;
$$;
reset role;
