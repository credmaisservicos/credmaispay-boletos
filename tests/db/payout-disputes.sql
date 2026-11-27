-- requires: payment-method-exclusivity.sql
do $$
declare
  v_store uuid:=current_setting('qa.payments.store')::uuid;
  v_owner uuid:=current_setting('qa.payments.owner')::uuid;
  v_sale uuid:=current_setting('qa.payments.sale')::uuid;
  v_other_store uuid:=gen_random_uuid();
  v_other_owner uuid:=gen_random_uuid();
  v_finance uuid:=gen_random_uuid();
  v_analyst uuid:=gen_random_uuid();
  v_payout uuid;
  v_ticket uuid;
  v_attachment uuid;
  v_read jsonb;
begin
  if has_function_privilege('anon','public.open_payout_dispute(uuid,text,bigint)','execute') then
    raise exception 'anonymous payout dispute access';
  end if;
  insert into auth.users(id,email) select u,u::text||'@example.invalid' from unnest(array[v_finance,v_analyst,v_other_owner]) u;
  insert into public.stores(id,name,slug) values(v_other_store,'Outra loja QA','payout-dispute-other-'||v_other_store);
  insert into public.user_memberships(user_id,store_id,role,operator_role) values(v_other_owner,v_other_store,'store_admin',null),
    (v_finance,null,'operator','finance'),(v_analyst,null,'operator','analyst');
  update public.sales set entry_cents=0 where id=v_sale;
  perform private.create_sale_advance(v_sale);
  select id into strict v_payout from public.store_payouts where sale_id=v_sale and source='advance' and status<>'cancelled';

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  set local role authenticated;
  v_read:=public.open_payout_dispute(v_payout,'Recebimento com valor divergente',10045);
  v_ticket:=(v_read->>'id')::uuid;
  if v_ticket is null or v_read->>'created' is distinct from 'true' then raise exception 'the store could not open a dispute'; end if;
  v_read:=public.open_payout_dispute(v_payout,'Pedido repetido com outro valor',999);
  if v_read is distinct from jsonb_build_object('id',v_ticket,'created',false) then raise exception 'retry created another dispute'; end if;
  if not exists(select 1 from public.support_tickets where id=v_ticket and payout_id=v_payout and payout_dispute_expected_cents=10045 and status='open')
    or (select count(*) from public.support_messages where ticket_id=v_ticket)<>1 then
    raise exception 'the payout reference, original amount, or reason was not preserved';
  end if;
  v_attachment:=public.register_support_attachment(v_ticket,v_store::text||'/'||gen_random_uuid()||'.pdf','qa-comprovante.pdf','application/pdf',120);
  if not exists(select 1 from public.support_attachments where id=v_attachment and ticket_id=v_ticket) then
    raise exception 'private attachment was not linked to the existing conversation';
  end if;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_other_owner,'aal','aal2')::text,true);
  begin
    perform public.open_payout_dispute(v_payout,'Tentativa de outra loja',10045);
    raise exception 'another store opened the existing dispute';
  exception when insufficient_privilege then null; end;
  if exists(select 1 from public.support_tickets where id=v_ticket)
    or exists(select 1 from public.support_attachments where id=v_attachment) then raise exception 'another store saw the private case'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_analyst,'aal','aal2')::text,true);
  if exists(select 1 from public.support_tickets where id=v_ticket) or exists(select 1 from public.support_messages where ticket_id=v_ticket)
    or exists(select 1 from public.support_attachments where id=v_attachment) then raise exception 'credit analyst saw a finance dispute'; end if;
  begin
    perform public.reply_support_case(v_ticket,'Resposta de operador sem acesso financeiro',false);
    raise exception 'credit analyst answered the dispute';
  exception when insufficient_privilege then null; end;
  begin
    perform public.close_support_ticket(v_ticket);
    raise exception 'credit analyst closed the dispute';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_finance,'aal','aal2')::text,true);
  if not exists(select 1 from public.support_attachments where id=v_attachment)
    or not exists(select 1 from public.user_notifications where href='/operador/suporte/'||v_ticket) then
    raise exception 'finance could not see the private attachment and assigned queue notification';
  end if;
  insert into public.operator_internal_notes(entity,entity_id,body) values('support_ticket',v_ticket,'Conferir dados da antecipação');
  perform public.reply_support_case(v_ticket,'Conferência registrada no atendimento',false);
  if not exists(select 1 from public.support_tickets where id=v_ticket and status='answered') then raise exception 'finance reply did not update the status'; end if;
  perform public.close_support_ticket(v_ticket);

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  if not exists(select 1 from public.support_tickets where id=v_ticket and status='closed')
    or not exists(select 1 from public.support_messages where ticket_id=v_ticket and author_id=v_finance and from_operator) then
    raise exception 'the store did not receive the financial response and closure status';
  end if;
  if public.open_payout_dispute(v_payout,'Pedido repetido depois do encerramento',11000) is distinct from jsonb_build_object('id',v_ticket,'created',false) then
    raise exception 'a closed dispute was duplicated instead of preserving its history';
  end if;
  reset role;

  if exists(select 1 from public.user_notifications where user_id=v_analyst and href='/operador/suporte/'||v_ticket)
    or not exists(select 1 from public.audit_events where store_id=v_store and event_type='payout.disputed'
      and details->>'ticket_id'=v_ticket::text and details->>'expected_cents'='10045') then
    raise exception 'dispute notification was over-broad or evidence was lost';
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_analyst,'aal','aal2')::text,true);
  set local role authenticated;
  if exists(select 1 from public.operator_internal_notes where entity='support_ticket' and entity_id=v_ticket)
    or exists(select 1 from public.audit_events where event_type='payout.disputed' and details->>'ticket_id'=v_ticket::text) then
    raise exception 'credit analyst saw the finance note or audit amount';
  end if;
  reset role;
end;
$$;
