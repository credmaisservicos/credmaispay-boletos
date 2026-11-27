-- requires: payment-method-exclusivity.sql
do $$
declare
  v_store uuid:=current_setting('qa.payments.store')::uuid;
  v_other uuid:=gen_random_uuid(); v_admin uuid:=gen_random_uuid(); v_finance uuid:=gen_random_uuid();
  v_day date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_claims jsonb:=jsonb_build_object('role','authenticated','aal','aal2','amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))));
  v_result jsonb; v_version bigint;
begin
  insert into auth.users(id,email) values(v_admin,v_admin||'@example.invalid'),(v_finance,v_finance||'@example.invalid');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at) values(gen_random_uuid(),v_admin,'verified','totp',now(),now());
  insert into public.user_memberships(user_id,role,operator_role) values(v_admin,'operator','admin'),(v_finance,'operator','finance');
  insert into public.stores(id,name,slug,segment) values(v_other,'Other unit','provision-other-'||v_other,'oficina');
  update public.stores set segment='otica' where id=v_store;
  update public.installments set due_on=v_day-31 where id=current_setting('qa.payments.installment')::uuid;
  update public.installments set agreement_id=current_setting('qa.payments.agreement')::uuid,due_on=v_day-100 where id=current_setting('qa.payments.installment2')::uuid;
  update public.agreements set status='active' where id=current_setting('qa.payments.agreement')::uuid;
  update public.agreement_installments set due_on=v_day-95 where id=current_setting('qa.payments.agreement_item')::uuid;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_finance))::text,true);
  set local role authenticated;
  v_result:=public.operator_portfolio_report(v_store,'otica');
  v_version:=(v_result->'policy'->>'version')::bigint;
  if v_result->'policy'->'rates_bps' is distinct from '[300,1000,3000,5000,10000]'::jsonb
    or v_result->'buckets'->1->>'amount_cents' is distinct from '5000' or v_result->'buckets'->3->>'amount_cents' is distinct from '5000'
    or v_result->'buckets'->1->>'provision_cents' is distinct from '500' or v_result->'aging'->0->>'d90_plus_cents' is distinct from '5000'
    or jsonb_array_length(v_result->'aging')<>1 then raise exception 'legacy rates or deduplicated portfolio incorrectly reported: %',v_result; end if;
  if jsonb_array_length(public.operator_portfolio_report(v_store,'oficina')->'aging')<>0 then raise exception 'segment widened the aging result'; end if;
  begin perform public.configure_operator_provision(v_version,array[400,1000,3000,5000,10000]);
    raise exception 'finance changed assumptions'; exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims',(jsonb_set(v_claims,'{amr,0,timestamp}',to_jsonb(floor(extract(epoch from now()))-301))||jsonb_build_object('sub',v_admin))::text,true);
  begin perform public.configure_operator_provision(v_version,array[400,1000,3000,5000,10000]);
    raise exception 'old code could revise assumptions'; exception when invalid_authorization_specification then null; end;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_admin))::text,true);
  if public.configure_operator_provision(v_version,array[300,2000,3000,5000,10000]) is distinct from 'saved' then raise exception 'admin could not revise estimate'; end if;
  if public.configure_operator_provision(v_version,array[300,2300,3000,5000,10000]) is distinct from 'changed' then raise exception 'stale admin overwrote estimates'; end if;
  v_result:=public.operator_portfolio_report(v_store,'otica');
  if v_result->'buckets'->1->>'provision_cents' is distinct from '1000' or jsonb_array_length(v_result->'history')<>2
    or v_result->'history'->1->'rates_bps' is distinct from '[300,1000,3000,5000,10000]'::jsonb then raise exception 'version or historical assumption dropped'; end if;
  reset role;
end;
$$;
