-- requires: payment-method-exclusivity.sql
reset role;
do $$
declare
  v_store uuid:=current_setting('qa.payments.store')::uuid;
  v_owner uuid:=current_setting('qa.payments.owner')::uuid;
  v_topup uuid;
begin
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  set local role authenticated;
  v_topup:=public.create_store_credit_topup(7500);
  if v_topup is distinct from public.create_store_credit_topup(7500) or v_topup=public.create_store_credit_topup(8000) then
    raise exception 'open recharge must be reused only for the same amount';
  end if;
  begin
    perform public.operator_charge_timeline('asaas:sandbox:pay_test_charge');
    raise exception 'store accessed operator charge timeline';
  exception when insufficient_privilege then null;
  end;
  reset role;
end;
$$;
