-- requires: store-network-overview.sql

select set_config('qa.net.dup_first',id::text,true) from public.customers where store_id=current_setting('qa.net.branch')::uuid;
select set_config('qa.net.dup_other',gen_random_uuid()::text,true);
select set_config('qa.net.dup_foreign',gen_random_uuid()::text,true);
select set_config('qa.net.dup_staff',gen_random_uuid()::text,true);
select set_config('qa.net.dup_finance',gen_random_uuid()::text,true);
insert into auth.users(id,email)
select id::uuid,id||'@example.invalid' from unnest(array[current_setting('qa.net.dup_staff'),current_setting('qa.net.dup_finance')]) person(id);
insert into public.user_memberships(user_id,role,store_id,staff_profile,operator_role) values
  (current_setting('qa.net.dup_staff')::uuid,'store_staff',current_setting('qa.net.branch')::uuid,'vendedor',null),
  (current_setting('qa.net.dup_finance')::uuid,'operator',null,null,'finance');
update public.stores set staff_sees_own_only=true where id=current_setting('qa.net.branch')::uuid;
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by,archived_at) values
  (current_setting('qa.net.dup_other')::uuid,current_setting('qa.net.branch')::uuid,'QA Ficha duplicada','11144477735','11900000099',
    'qa-possible-duplicate@example.invalid',current_setting('qa.net.dup_staff')::uuid,now()),
  (current_setting('qa.net.dup_foreign')::uuid,current_setting('qa.net.other')::uuid,'QA Cliente de outra loja','04050479234','',
    '',current_setting('qa.net.owner')::uuid,null);

select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.net.branch'))::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.dup_staff'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
begin
  begin
    perform public.request_customer_duplicate_review(current_setting('qa.net.dup_other')::uuid,current_setting('qa.net.dup_first')::uuid,'contato');
    raise exception 'staff attached someone else''s customer in an own-only unit';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.owner'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
declare v_first uuid:=current_setting('qa.net.dup_first')::uuid; v_other uuid:=current_setting('qa.net.dup_other')::uuid;
  v_case jsonb; v_ticket uuid;
begin
  begin
    perform public.request_customer_duplicate_review(v_first,current_setting('qa.net.dup_foreign')::uuid,'nome');
    raise exception 'a foreign unit record was attached';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.request_customer_duplicate_review(v_first,v_first,'nome');
    raise exception 'the selected pair included one record twice';
  exception when invalid_parameter_value then null;
  end;
  v_case:=public.request_customer_duplicate_review(v_first,v_other,'contato');
  v_ticket:=(v_case->>'ticket_id')::uuid;
  if v_ticket is null or v_case->>'opened' is distinct from 'true' then raise exception 'support case was not opened'; end if;
  if public.request_customer_duplicate_review(v_other,v_first,'nome') is distinct from jsonb_build_object('ticket_id',v_ticket,'opened',false) then
    raise exception 'reverse replay opened another support case or changed evidence';
  end if;
  if public.operator_customer_duplicate_review(v_ticket) is not null then raise exception 'store can read operator-only link data'; end if;
  if not exists(select 1 from public.support_tickets where id=v_ticket and status='open' and subject='Revisão de cadastros duplicados')
    or public.support_response_deadline(v_ticket) is null then raise exception 'support lifecycle or response deadline absent'; end if;
  perform set_config('qa.net.dup_ticket',v_ticket::text,true);
end;
$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.dup_finance'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
begin
  if public.operator_customer_duplicate_review(current_setting('qa.net.dup_ticket')::uuid) is not null then
    raise exception 'operator without credit permission saw customer link data';
  end if;
end;
$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.operator'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
declare v_review jsonb:=public.operator_customer_duplicate_review(current_setting('qa.net.dup_ticket')::uuid);
begin
  if v_review->>'reason' is distinct from 'contato' or jsonb_array_length(v_review->'customers')<>2
    or not (v_review->'customers' @> '[{"cpf":"11144477735","archived":true},{"cpf":"52998224725","archived":false}]'::jsonb)
    or v_review::text like '%qa-possible-duplicate@example.invalid%' then raise exception 'operator comparison has wrong scope or extra data: %',v_review; end if;
  if public.operator_customer_duplicate_review(gen_random_uuid()) is not null then raise exception 'fabricated case returned links'; end if;
end;
$$;
reset role;

do $$
declare v_ticket uuid:=current_setting('qa.net.dup_ticket')::uuid;
begin
  if (select count(*) from private.customer_duplicate_review_requests where ticket_id=v_ticket)<>1
    or (select count(*) from public.audit_events where event_type='customer.duplicate_review_requested' and details->>'ticket_id'=v_ticket::text)<>1
    or (select count(*) from public.support_messages where ticket_id=v_ticket)<>1
    or exists(select 1 from public.support_messages where ticket_id=v_ticket and (body like '%11144477735%' or body like '%QA Ficha duplicada%')) then
    raise exception 'audit or support replay duplicated, or stored customer data in the chat';
  end if;
  if exists(select 1 from public.cpf_identity_links where cpf_a='11144477735' and cpf_b='52998224725')
    or not exists(select 1 from public.customers where id=current_setting('qa.net.dup_first')::uuid and archived_at is null)
    or not exists(select 1 from public.customers where id=current_setting('qa.net.dup_other')::uuid and archived_at is not null)
    or (select count(*) from public.sales where store_id=current_setting('qa.net.branch')::uuid)<>2 then
    raise exception 'a duplicate review automatically linked, merged or changed the customer history';
  end if;
  if has_function_privilege('anon','public.request_customer_duplicate_review(uuid,uuid,text)','EXECUTE')
    or has_function_privilege('anon','public.operator_customer_duplicate_review(uuid)','EXECUTE') then raise exception 'anonymous duplicate review access'; end if;
end;
$$;
