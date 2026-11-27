-- requires: payment-method-exclusivity.sql
do $$
declare
  v_store uuid:=current_setting('qa.payments.store')::uuid;
  v_owner uuid:=current_setting('qa.payments.owner')::uuid;
  v_other uuid:=gen_random_uuid(); v_other_owner uuid:=gen_random_uuid();
  v_day date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_result jsonb;
  v_batch_started timestamptz;
begin
  if has_function_privilege('anon','public.store_portfolio_history()','execute') or
    has_function_privilege('authenticated','public.capture_store_portfolio_months()','execute') then
    raise exception 'bad portfolio read/write grants';
  end if;
  insert into auth.users(id,email) values(v_other_owner,v_other_owner||'@example.invalid');
  insert into public.stores(id,name,slug) values(v_other,'Other synthetic portfolio','portfolio-other-'||v_other);
  insert into public.user_memberships(user_id,store_id,role) values(v_other_owner,v_other,'store_admin');
  update public.installments set due_on=v_day-30 where id=current_setting('qa.payments.installment')::uuid;
  update public.installments set due_on=v_day-40,agreement_id=current_setting('qa.payments.agreement')::uuid
    where id=current_setting('qa.payments.installment2')::uuid;
  update public.agreements set status='active' where id=current_setting('qa.payments.agreement')::uuid;
  update public.agreement_installments set due_on=v_day-5 where id=current_setting('qa.payments.agreement_item')::uuid;

  perform set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
  set local role service_role;
  if public.capture_store_portfolio_months()<2 then raise exception 'first capture missed an eligible unit'; end if;
  if public.capture_store_portfolio_months()<>0 then raise exception 'repeated monthly capture added another row'; end if;
  reset role;
  update public.installments set due_on=v_day+5 where id=current_setting('qa.payments.installment')::uuid;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  set local role authenticated;
  v_result:=public.store_portfolio_history();
  if v_result->'current'->>'open_cents' is distinct from '10000' or v_result->'current'->>'overdue_cents' is distinct from '5000'
    or v_result->'current'->>'late_customers' is distinct from '1' or jsonb_array_length(v_result->'months')<>12
    or v_result->'months'->0->>'overdue_cents' is distinct from '10000' or v_result->'months'->0->>'captured_at' is null
    or v_result->'months'->1->'captured_at' is distinct from 'null'::jsonb or v_result->'months'->1->'open_cents' is distinct from 'null'::jsonb then
    raise exception 'bad snapshot/current predicate, altered history or fabricated gap: %',v_result; end if;
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_other)::text,true);
  begin perform public.store_portfolio_history();
    raise exception 'unauthorized transversal portfolio read'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_other_owner,'aal','aal2')::text,true);
  v_result:=public.store_portfolio_history();
  if v_result->'months'->0->>'overdue_cents' is distinct from '0' then raise exception 'another unit saw the portfolio'; end if;
  reset role;
  insert into public.stores(id,name,slug)
    select k.id,'Synthetic batch unit','portfolio-batch-'||k.id from (select gen_random_uuid() id from generate_series(1,204)) k;
  perform set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
  set local role service_role;
  v_batch_started:=clock_timestamp();
  if public.capture_store_portfolio_months()<>200 then raise exception 'monthly job did not limit the first batch to 200'; end if;
  if public.capture_store_portfolio_months()<>4 then raise exception 'monthly job did not resume at the remaining four units'; end if;
  if public.capture_store_portfolio_months()<>0 then raise exception 'monthly job did not stop after all units were captured'; end if;
  raise notice 'portfolio capture of 204 synthetic empty stores in three calls: % ms',round(extract(epoch from clock_timestamp()-v_batch_started)*1000,1);
  reset role;
end;
$$;
