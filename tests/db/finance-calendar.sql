-- requires: receivables-effective-due.sql
reset role;
do $$
declare
  op uuid:=gen_random_uuid();
  d date:=(now() at time zone 'America/Sao_Paulo')::date;
  t bigint;
  n bigint;
  expected bigint;
begin
  insert into auth.users(id,email) values(op,op||'@qa.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(op,'operator','finance');
  perform set_config('request.headers','{}',true);
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',op,'aal','aal2')::text,true);
  set local role authenticated;
  select sum(amount_cents),sum(installment_count) into t,n from public.operator_receivable_calendar(d,d+29);
  select sum(amount_cents) into expected from public.operator_receivables_summary(null,d,d+29) where view='proximos';
  if t is null or n<2 or t<15000 or t is distinct from expected then
    raise exception 'forecast disagrees with receivables: %, %, %',t,n,expected;
  end if;
  begin
    perform * from public.operator_receivable_calendar(d,d+30);
    raise exception 'oversized request accepted';
  exception when invalid_parameter_value then null;
  end;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.delivery.user_a'),'aal','aal2')::text,true);
  begin
    perform * from public.operator_receivable_calendar(d,d+6);
    raise exception 'store read operator calendar';
  exception when insufficient_privilege then null;
  end;
  reset role;
end;
$$;
