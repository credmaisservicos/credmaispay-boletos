-- requires: store-modules.sql
select set_config('qa.sim.app',gen_random_uuid()::text,true);
select set_config('qa.sim.first',gen_random_uuid()::text,true);
select set_config('qa.sim.second',gen_random_uuid()::text,true);
insert into public.customers(id,store_id,full_name,cpf,phone,email,postal_code,address_number,birth_date,created_by)
values
  (current_setting('qa.sim.first')::uuid,current_setting('qa.sm.store_a')::uuid,'Pessoa Sinal QA','19200000001','+55 (11) 97000-4001',' shared-signal@example.test ','11700-555','42 A','1985-11-01',current_setting('qa.sm.user_a')::uuid),
  (current_setting('qa.sim.second')::uuid,current_setting('qa.sm.store_a')::uuid,'pessoa sinal qa','19200000002','11970004001','SHARED-SIGNAL@example.test','11700555','42a','1985-11-01',current_setting('qa.sm.user_a')::uuid),
  (gen_random_uuid(),current_setting('qa.sm.store_b')::uuid,'Pessoa Sinal QA','19200000001','11970004001','shared-signal@example.test','11700555','42A','1985-11-01',current_setting('qa.sm.user_a')::uuid),
  (gen_random_uuid(),current_setting('qa.sm.store_a')::uuid,'Importação QA','19200000003','','shared@cliente.invalid','00000-000','s/n',null,current_setting('qa.sm.user_a')::uuid),
  (gen_random_uuid(),current_setting('qa.sm.store_a')::uuid,'Importação QA','19200000004','','shared@cliente.invalid','00000000','s/n',null,current_setting('qa.sm.user_a')::uuid);
insert into public.customers(store_id,full_name,cpf,phone,email,created_by)
select current_setting('qa.sm.store_a')::uuid,'Paginação QA '||n,'19201'||lpad(n::text,6,'0'),
  '11980'||lpad(((n+1)/2)::text,6,'0'),'paging-'||n||'@example.test',current_setting('qa.sm.user_a')::uuid
from generate_series(1,44) n;
insert into public.customers(store_id,full_name,cpf,phone,email,created_by)
select current_setting('qa.sm.store_a')::uuid,'Membro QA '||n,'19202'||lpad(n::text,6,'0'),'11970004001','member-'||n||'@example.test',current_setting('qa.sm.user_a')::uuid
from generate_series(1,13) n;
insert into public.applications(id,store_id,customer_id,request_key,proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by)
values(current_setting('qa.sim.app')::uuid,current_setting('qa.sm.store_a')::uuid,current_setting('qa.sim.first')::uuid,gen_random_uuid(),10000,1,10000,current_date+30,current_setting('qa.sm.user_a')::uuid);

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$declare n integer; begin
  n:=public.refresh_customer_similarity_signals(5);
  if n<>5 then raise exception 'refresh did not honor chunk size: %',n; end if;
  loop exit when public.refresh_customer_similarity_signals(17)=0; end loop;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.operator'),'aal','aal2')::text,true);
set local role authenticated;
do $$
declare v_app uuid:=current_setting('qa.sim.app')::uuid; v_page jsonb; v_other jsonb; v_group uuid; v_phone uuid; v_revision uuid; v_comparison jsonb;
begin
  v_page:=public.operator_customer_similarity_groups(1,false);
  v_other:=public.operator_customer_similarity_groups(2,false);
  if (v_page->>'count')::int<>26 or jsonb_array_length(v_page->'items')<>20 or jsonb_array_length(v_other->'items')<>6
    or (v_page->>'pending')::boolean or v_page::text like '%11970004001%' or v_page::text like '%shared-signal%' then
    raise exception 'pagination, placeholders or masked values failed: % / %',v_page,v_other;
  end if;
  if (select count(*) from public.operator_customer_similarity_badges(array[v_app]))<>4 then raise exception 'signal reasons missing from request'; end if;
  select group_id into v_group from public.operator_customer_similarity_badges(array[v_app]) where reason='email';
  select group_id into v_phone from public.operator_customer_similarity_badges(array[v_app]) where reason='telefone';
  perform set_config('qa.sim.group',v_group::text,true);
  v_revision:=(public.operator_customer_similarity_comparison(v_group,1,v_app)->>'revision')::uuid;
  perform set_config('qa.sim.revision',v_revision::text,true);
  v_comparison:=public.operator_customer_similarity_comparison(v_phone,1,v_app);
  if (v_comparison->>'count')::int<>15 or v_comparison#>>'{items,0,id}' is distinct from current_setting('qa.sim.first')
    or jsonb_array_length(v_comparison->'items')<>12 or v_comparison::text like '%11970004001%' or v_comparison::text like '%shared-signal%' then
    raise exception 'comparison disclosed signal input or did not anchor current application: %',v_comparison;
  end if;
  if jsonb_array_length(public.operator_customer_similarity_comparison(v_phone,2,v_app)->'items')<>3 then raise exception 'group members were truncated'; end if;
  if exists(select 1 from public.cpf_identity_links where cpf_a='19200000001' and cpf_b='19200000002') then raise exception 'similarity auto-linked the CPF'; end if;

  perform public.dismiss_similar_customers('telefone','11970004001',false);
  if exists(select 1 from public.operator_customer_similarity_badges(array[v_app]) where reason='telefone') then raise exception 'legacy review ignored'; end if;
  if not public.operator_review_customer_similarity(v_phone,(v_comparison->>'revision')::uuid,true) then raise exception 'legacy review could not be undone'; end if;
  if public.operator_link_customer_similarity(v_group,current_setting('qa.sim.first')::uuid,current_setting('qa.sm.customer_a')::uuid) then
    raise exception 'customer outside evidence was linked';
  end if;
  if not public.operator_link_customer_similarity(v_group,current_setting('qa.sim.first')::uuid,current_setting('qa.sim.second')::uuid) then raise exception 'explicit in-group linkage failed'; end if;
  if not public.operator_review_customer_similarity(v_group,v_revision,false) then raise exception 'group review unavailable'; end if;
  if (select count(*) from public.operator_customer_similarity_badges(array[v_app]))<>3 then raise exception 'reviewed signal remained on application'; end if;
end $$;
reset role;

insert into public.customers(store_id,full_name,cpf,phone,email,created_by)
values(current_setting('qa.sm.store_a')::uuid,'Novo integrante QA','19200000005','11970004002','shared-signal@example.test',current_setting('qa.sm.user_a')::uuid);
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select public.refresh_customer_similarity_signals(20);
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.operator'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
  if (select count(*) from public.operator_customer_similarity_badges(array[current_setting('qa.sim.app')::uuid]))<>4 then
    raise exception 'a new CPF remained hidden under a different-person decision'; end if;
  if public.operator_review_customer_similarity(current_setting('qa.sim.group')::uuid,current_setting('qa.sim.revision')::uuid,false) then
    raise exception 'a stale confirmation dismissed new members'; end if;
end $$;
reset role;

update public.customers set archived_at=now() where id=current_setting('qa.sim.first')::uuid;
set local role authenticated;
do $$begin
  if exists(select 1 from public.operator_customer_similarity_badges(array[current_setting('qa.sim.app')::uuid])) then
    raise exception 'stale signals were still visible before a queued refresh'; end if;
  if public.operator_customer_similarity_comparison(current_setting('qa.sim.group')::uuid,1,null) is not null then
    raise exception 'awaiting refresh could expose an obsolete comparison'; end if;
end $$;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_a'),'aal','aal2')::text,true);
do $$begin
  begin perform public.operator_customer_similarity_groups(1,false); raise exception 'store read cross-unit signals'; exception when insufficient_privilege then null; end;
  begin perform public.refresh_customer_similarity_signals(5); raise exception 'store ran service queue'; exception when insufficient_privilege then null; end;
end $$;
reset role;
