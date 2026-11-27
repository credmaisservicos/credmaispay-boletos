-- requires: payment-method-exclusivity.sql
do $$
declare
  v_first uuid:=gen_random_uuid();
  v_second uuid:=gen_random_uuid();
  v_sale uuid:=current_setting('qa.payments.sale')::uuid;
  v_item record;
  v_reservation uuid;
  v_request uuid;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_jwt jsonb:=jsonb_build_object('role','authenticated','aal','aal2',
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))));
  v_stale jsonb:=jsonb_set(v_jwt,'{amr,0,timestamp}',to_jsonb(floor(extract(epoch from now()))-301));
begin
  insert into auth.users(id,email) values(v_first,v_first||'@example.invalid'),(v_second,v_second||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role)
  values(v_first,'operator','admin'),(v_second,'operator','finance');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  values(gen_random_uuid(),v_first,'verified','totp',now(),now()),(gen_random_uuid(),v_second,'verified','totp',now(),now());
  update public.platform_settings set dual_approval_limit_cents=1 where singleton;
  update public.sales set entry_cents=1000,entry_status='pending' where id=v_sale;

  for v_item in select * from (values
    ('installment',current_setting('qa.payments.installment2')::uuid,5000::bigint,5000::bigint),
    ('entry',v_sale,null::bigint,1000::bigint),
    ('agreement_installment',current_setting('qa.payments.agreement_item')::uuid,5000::bigint,5000::bigint)
  ) items(kind,object_id,received,amount) loop
    perform set_config('request.jwt.claims','{"role":"service_role"}',true);
    set local role service_role;
    v_reservation:=(public.reserve_manual_writeoff_for_confirmation(v_item.kind,v_item.object_id,v_today,v_item.received)->>'reservation_id')::uuid;
    reset role;
    if v_reservation is null then raise exception 'no reservation for %',v_item.kind; end if;

    perform set_config('request.jwt.claims',(v_jwt||jsonb_build_object('sub',v_first))::text,true);
    set local role authenticated;
    if public.authorize_manual_payment_writeoff(v_reservation,v_today,v_item.received,'Comprovante QA',null) is distinct from 'awaiting_second' then
      raise exception 'first actor went beyond review for %',v_item.kind;
    end if;
    select id into v_request from public.pending_ledger_approvals(0)
      where action='manual_payment' and object_id=v_item.object_id and requested_by_me and amount_cents=v_item.amount;
    if v_request is null
      or public.authorize_manual_payment_writeoff(v_reservation,v_today,v_item.received,'Comprovante QA',v_request) is distinct from 'own_request'
      or public.manual_payment_approval(v_request) is not null then
      raise exception 'the requester confirmed or could not find their % approval',v_item.kind;
    end if;
    begin
      perform public.authorize_manual_payment_writeoff(v_reservation,v_today,v_item.received);
      raise exception 'previous application authorized provider writes without second approval';
    exception when invalid_authorization_specification then null;
    end;

    perform set_config('request.jwt.claims',(v_stale||jsonb_build_object('sub',v_second))::text,true);
    begin
      perform public.authorize_manual_payment_writeoff(v_reservation,v_today,v_item.received,'Comprovante QA',v_request);
      raise exception 'stale second operator approved %',v_item.kind;
    exception when invalid_authorization_specification then null;
    end;
    perform set_config('request.jwt.claims',(v_jwt||jsonb_build_object('sub',v_second))::text,true);
    if public.manual_payment_approval(v_request)->>'note' is distinct from 'Comprovante QA'
      or public.authorize_manual_payment_writeoff(v_reservation,v_today,v_item.received,'Comprovante QA',v_request) is distinct from 'authorized' then
      raise exception 'second actor could not complete exact % approval',v_item.kind;
    end if;
    reset role;

    perform set_config('request.jwt.claims','{"role":"service_role"}',true);
    set local role service_role;
    if v_item.kind='installment' then
      perform public.release_sale_payment_creation(v_reservation);
      v_reservation:=(public.reserve_manual_writeoff_for_confirmation(v_item.kind,v_item.object_id,v_today,v_item.received)->>'reservation_id')::uuid;
      reset role;
      perform set_config('request.jwt.claims',(v_jwt||jsonb_build_object('sub',v_second))::text,true);
      set local role authenticated;
      if public.authorize_manual_payment_writeoff(v_reservation,v_today,v_item.received,'Comprovante QA',v_request) is distinct from 'authorized' then
        raise exception 'the second approver cannot resume a previously authorized write-off';
      end if;
      reset role;
      perform set_config('request.jwt.claims','{"role":"service_role"}',true);
      set local role service_role;
    end if;
    perform public.invalidate_manual_payment_pix(v_reservation);
    reset role;
    perform set_config('request.jwt.claims',(v_jwt||jsonb_build_object('sub',v_second))::text,true);
    set local role authenticated;
    case v_item.kind
      when 'installment' then
        begin
          perform public.mark_installment_paid(v_item.object_id,v_today,'Nota alterada',v_item.received,v_reservation);
          raise exception 'the final write-off changed the approved evidence';
        exception when invalid_parameter_value then null;
        end;
        perform public.mark_installment_paid(v_item.object_id,v_today,'Comprovante QA',v_item.received,v_reservation);
      when 'entry' then perform public.mark_entry_paid(v_item.object_id,v_today,'Comprovante QA',v_reservation);
      when 'agreement_installment' then
        perform public.mark_agreement_installment_paid(v_item.object_id,v_today,'Comprovante QA',v_item.received,v_reservation);
    end case;
    if exists(select 1 from public.pending_ledger_approvals(0) where id=v_request) then
      raise exception 'posted % stayed in the approvals queue',v_item.kind;
    end if;
    reset role;
    if not exists(select 1 from public.audit_events e where e.event_type='finance.manual_payment_applied' and e.actor_id=v_second
      and e.details->>'request_id'=v_request::text and e.details->>'requested_by'=v_first::text
      and (e.details->>'amount_cents')::bigint=v_item.amount) then raise exception 'missing two-person audit for %',v_item.kind; end if;
  end loop;
  if not exists(select 1 from public.installments where id=current_setting('qa.payments.installment2')::uuid and status='paid' and paid_amount_cents=5000)
    or not exists(select 1 from public.sales where id=v_sale and entry_status='paid' and entry_paid_method='manual')
    or not exists(select 1 from public.agreement_installments where id=current_setting('qa.payments.agreement_item')::uuid and status='paid' and paid_amount_cents=5000)
    then raise exception 'the manual write-offs did not reach the correct obligations'; end if;
  update public.agreement_installments set status='open' where id=current_setting('qa.payments.agreement_item')::uuid;
  update public.agreements set status='active' where id=current_setting('qa.payments.agreement')::uuid;
  set local role authenticated;
  if public.manual_payment_approval(v_request) is not null
    or exists(select 1 from public.pending_ledger_approvals(0) where id=v_request) then
    raise exception 'a reopened obligation could reuse an already executed approval';
  end if;
  reset role;
end;
$$;
