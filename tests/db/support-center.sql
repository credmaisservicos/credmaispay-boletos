begin;

select set_config('qa.support.a', gen_random_uuid()::text, true);
select set_config('qa.support.b', gen_random_uuid()::text, true);
select set_config('qa.support.user_a', gen_random_uuid()::text, true);
select set_config('qa.support.user_b', gen_random_uuid()::text, true);
select set_config('qa.support.operator', gen_random_uuid()::text, true);
select set_config('qa.support.fee_a', gen_random_uuid()::text, true);
select set_config('qa.support.fee_b', gen_random_uuid()::text, true);
select set_config('request.headers', '{}', true);

insert into auth.users (id, email)
select id::uuid, id || '@example.invalid' from unnest(array[
  current_setting('qa.support.user_a'), current_setting('qa.support.user_b'), current_setting('qa.support.operator')
]) id;
insert into public.stores (id, name, slug) values
  (current_setting('qa.support.a')::uuid, 'QA Suporte A', 'qa-support-' || current_setting('qa.support.a')),
  (current_setting('qa.support.b')::uuid, 'QA Suporte B', 'qa-support-' || current_setting('qa.support.b'));
insert into public.user_memberships (user_id, store_id, role, operator_role) values
  (current_setting('qa.support.user_a')::uuid, current_setting('qa.support.a')::uuid, 'store_admin', null),
  (current_setting('qa.support.user_b')::uuid, current_setting('qa.support.b')::uuid, 'store_admin', null),
  (current_setting('qa.support.operator')::uuid, null, 'operator', 'admin');
insert into public.store_fees (id, store_id, kind, amount_cents, due_on, reference_month) values
  (current_setting('qa.support.fee_a')::uuid, current_setting('qa.support.a')::uuid, 'monthly', 1000, current_date + 3, date_trunc('month', current_date)::date),
  (current_setting('qa.support.fee_b')::uuid, current_setting('qa.support.b')::uuid, 'monthly', 1000, current_date + 3, date_trunc('month', current_date)::date);
insert into public.support_tickets (store_id, subject, status)
select current_setting('qa.support.a')::uuid, 'QA filtro suporte ' || seq, 'open' from generate_series(1, 21) seq;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.support.user_a'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
do $$
declare v_id uuid; i integer;
begin
  v_id := public.open_support_case('QA filtro suporte cobrança', 'Podem conferir a mensalidade?', 'mensalidade', null, null, null, current_setting('qa.support.fee_a')::uuid);
  perform set_config('qa.support.ticket', v_id::text, true);
  if not exists (select 1 from public.support_tickets where support_tickets.id = v_id and category = 'mensalidade' and fee_id = current_setting('qa.support.fee_a')::uuid) then
    raise exception 'opening lost the category or linked record';
  end if;
  begin
    perform public.open_support_case('QA referência indevida', 'Chamada de outra unidade', 'mensalidade', null, null, null, current_setting('qa.support.fee_b')::uuid);
    raise exception 'foreign financial record was accepted';
  exception when insufficient_privilege then null;
  end;
  for i in 1..25 loop
    if not public.reserve_support_assistant() then raise exception 'valid assistant request rate-limited at %', i; end if;
  end loop;
  if public.reserve_support_assistant() then raise exception 'per-user assistant limit exceeded'; end if;
end$$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.support.operator'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
do $$
declare
  v_id uuid := current_setting('qa.support.ticket')::uuid;
  store_id uuid := current_setting('qa.support.a')::uuid;
  agent uuid := current_setting('qa.support.operator')::uuid;
  listing jsonb;
begin
  perform public.operator_update_support_ticket(v_id, agent, 'mensalidade', 'alta');
  listing := public.support_center_page('responder', 'QA filtro suporte', store_id, 'mensalidade', agent, false, 'alta', 1, 1);
  if listing->>'count' <> '1' or listing->'items'->0->>'id' <> v_id::text then
    raise exception 'triage filters must run before slicing: %', listing;
  end if;
  perform public.manage_support_case(v_id, 'pausar_1h', null, null);
  listing := public.support_center_page('pausados', 'QA filtro suporte', store_id, null, null, false, null, 1, 5);
  if listing->>'count' is distinct from '1' or listing->'items'->0->>'id' is distinct from v_id::text then raise exception 'paused ticket missing'; end if;
  if public.support_center_page('responder', 'QA filtro suporte cobrança', store_id, null, null, false, null, 1, 5)->>'count' is distinct from '0' then
    raise exception 'paused ticket is still in the response queue';
  end if;
  perform public.manage_support_case(v_id, 'retomar', null, null);
  perform public.reply_support_case(v_id, 'Envie o comprovante, por favor.', true);
  if not exists (select 1 from public.support_tickets where support_tickets.id = v_id and status = 'answered' and requested_reply_at = last_message_at) then
    raise exception 'explicit request for a store response disappeared';
  end if;
end$$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.support.user_b'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
do $$
declare v_id uuid := current_setting('qa.support.ticket')::uuid;
begin
  if (public.support_center_page('todos', '', null, null, null, false, null, 1, 100)->>'count')::integer <> 0 then raise exception 'foreign tickets visible'; end if;
  begin
    perform public.reply_support_case(v_id, 'Não deveria conseguir responder', true);
    raise exception 'foreign ticket accepted a reply';
  exception when insufficient_privilege then null;
  end;
end$$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.support.user_a'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
do $$
declare v_id uuid := current_setting('qa.support.ticket')::uuid; listing jsonb;
begin
  listing := public.support_center_page('aguardando', 'QA filtro suporte cobrança', null, null, null, false, null, 1, 5);
  if listing->'items'->0->>'unread' is distinct from 'true' then raise exception 'store did not see an unread reply: %', listing; end if;
  if exists (select 1 from public.support_ticket_events where ticket_id = v_id and operator_only) then raise exception 'store saw operator-only ticket events'; end if;
  perform public.reply_support_case(v_id, 'Segue a informação.', true);
  if not exists (select 1 from public.support_tickets where support_tickets.id = v_id and status = 'open' and requested_reply_at is null) then
    raise exception 'store reply must reset the request and send the case back to the operator';
  end if;
  begin
    perform public.manage_support_case(v_id, 'avaliar', 5, null);
    raise exception 'open case accepted a rating';
  exception when insufficient_privilege then null;
  end;
  perform public.close_support_ticket(v_id);
  perform public.manage_support_case(v_id, 'avaliar', 5, 'Resolvido');
  if not exists (select 1 from public.support_tickets where support_tickets.id = v_id and rating = 5) then raise exception 'closed ticket rating missing'; end if;
  if not exists (select 1 from public.support_ticket_events where ticket_id = v_id and event_type = 'rated') then raise exception 'rating missing from history'; end if;
end$$;
reset role;

rollback;
