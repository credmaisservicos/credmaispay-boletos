-- requires: customer-payment-proof-partial-cancellation.sql
do $$
declare
  v_sale uuid:=current_setting('qa.proof.sale')::uuid;
  v_item uuid:=current_setting('qa.proof.installment_open')::uuid;
  v_neighbor uuid:=current_setting('qa.proof.installment_cancelled')::uuid;
  v_finance uuid:=gen_random_uuid();
  v_other uuid:=gen_random_uuid();
  v_claim uuid;
  v_reservation jsonb;
begin
  if has_function_privilege('anon', 'public.reserve_installment_cancellation(uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.verify_installment_cancellation(uuid,text[])', 'execute')
    or not has_function_privilege('service_role', 'public.verify_installment_cancellation(uuid,text[])', 'execute') then
    raise exception 'unexpected cancellation RPC grants';
  end if;

  insert into auth.users(id,email) values(v_finance,v_finance||'@example.invalid'),(v_other,v_other||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_finance,'operator','admin'),(v_other,'operator','admin');
  update public.pix_automatic_authorizations set status='active' where sale_id=v_sale;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_finance,'aal','aal2')::text,true);
  set local role authenticated;
  begin
    perform public.reserve_installment_cancellation(v_item);
    raise exception 'reserved while Pix Automatic remained active';
  exception when invalid_parameter_value then null; end;
  reset role;
  update public.pix_automatic_authorizations set status='cancelled' where sale_id=v_sale;
  set local role authenticated;
  begin
    perform public.cancel_installment(v_item,'QA request');
    raise exception 'cancelled while Asaas remained payable';
  exception when invalid_parameter_value then null; end;
  v_reservation:=public.reserve_installment_cancellation(v_item);
  v_claim:=(v_reservation->>'reservation_id')::uuid;
  if v_claim is null or v_reservation->'charge_ids' is distinct from '["asaas:production:pay_partial_open"]'::jsonb then
    raise exception 'reservation missed the installment charge or included a neighbor';
  end if;
  begin
    perform public.cancel_installment(v_item,'QA request',v_claim);
    raise exception 'cancelled before the provider confirmation';
  exception when invalid_parameter_value then null; end;
  reset role;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  begin
    perform public.verify_installment_cancellation(v_claim,array['asaas:production:pay_wrong']);
    raise exception 'accepted a different charge';
  exception when invalid_parameter_value then null; end;
  perform public.verify_installment_cancellation(v_claim,array['asaas:production:pay_partial_open']);
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_other,'aal','aal2')::text,true);
  set local role authenticated;
  begin
    perform public.cancel_installment(v_item,'QA request',v_claim);
    raise exception 'another operator finalized the cancellation';
  exception when invalid_parameter_value then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_finance,'aal','aal2')::text,true);
  perform public.cancel_installment(v_item,'QA request',v_claim);
  reset role;
  if not exists(select 1 from public.installments where id=v_item and status='cancelled' and provider_charge_id is null and pix_copy_paste is null)
    or not exists(select 1 from public.installments where id=v_neighbor and status<>'cancelled')
    or not exists(select 1 from public.asaas_operations where target_reference='installment:'||v_item::text and state='closed')
    or exists(select 1 from public.sale_payment_creations where reservation_id=v_claim) then
    raise exception 'the verified cancellation did not close and release only the requested installment';
  end if;
end;
$$;
