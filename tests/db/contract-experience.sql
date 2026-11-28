-- Run migration 182 and this script inside one transaction; always ROLLBACK.
do $$declare k text; begin
  for k in select unnest(array['owner','store','customer','app','sale']) loop
    perform set_config('qa.contract.' || k, gen_random_uuid()::text, true);
  end loop;
end$$;
insert into auth.users(id,email) values(current_setting('qa.contract.owner')::uuid,current_setting('qa.contract.owner')||'@example.invalid');
insert into public.user_memberships(user_id,role,operator_role) values(current_setting('qa.contract.owner')::uuid,'operator','admin');
insert into public.stores(id,name,slug,billing_start_on) values(current_setting('qa.contract.store')::uuid,'Contract Experience QA','contract-qa-'||current_setting('qa.contract.store'),current_date+30);
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
values(current_setting('qa.contract.customer')::uuid,current_setting('qa.contract.store')::uuid,'Cliente Contrato QA','19100000146','','',current_setting('qa.contract.owner')::uuid);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
values(current_setting('qa.contract.app')::uuid,gen_random_uuid(),current_setting('qa.contract.store')::uuid,current_setting('qa.contract.customer')::uuid,1500,500,2,500,current_date+3,current_setting('qa.contract.owner')::uuid,now());
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
values(current_setting('qa.contract.sale')::uuid,current_setting('qa.contract.store')::uuid,current_setting('qa.contract.app')::uuid,1500,500,2,500,1000,current_setting('qa.contract.owner')::uuid);
insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents)
select current_setting('qa.contract.store')::uuid,current_setting('qa.contract.sale')::uuid,n,current_date+3+(n-1)*30,500 from generate_series(1,2)n;
set constraints all immediate;
do $$declare c public.sale_contracts; denied boolean:=false; begin
  select * into c from public.sale_contracts where sale_id=current_setting('qa.contract.sale')::uuid;
  if c.body is null or c.body not like '%CREDORA — CREDMAISPAY:%' or c.body not like '%LOJA VENDEDORA:%' or c.body like '%vendedora e credora%' then raise exception 'incorrect creditor roles'; end if;
  if c.body like '%{{%' or c.body like '%s/n, CEP%' or c.body not like '%Endereço não informado%' then raise exception 'incomplete placeholder or fabricated address'; end if;
  if c.body not like '%TOTAL A PAGAR, INCLUINDO A ENTRADA: R$ 15,00%' or c.body not like '%CET): 0,00%%' then raise exception 'financial terms changed'; end if;
  if c.body not like E'%1ª parcela:%\n2ª parcela:%' then raise exception 'schedule is not separated'; end if;
  if c.body_sha256 <> encode(extensions.digest(c.body,'sha256'),'hex') or c.status <> 'pending' then raise exception 'invalid contract evidence'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.contract.owner'),'role','authenticated','aal','aal2')::text,true);
  perform public.regenerate_sale_contract(c.sale_id);
  if not exists(select 1 from public.sale_contracts where id=c.id and body_sha256=c.body_sha256 and status='pending') then raise exception 'regeneration changed identity or financial text'; end if;
  update public.sale_contracts set status='accepted',accepted_at=now(),accepted_name='Cliente Contrato QA',accepted_sha256=body_sha256,
    accepted_ip='203.0.113.42',accepted_user_agent='CredMaisPay Contract QA' where id=c.id;
  begin update public.sale_contracts set body='MUTATED' where id=c.id;
  exception when sqlstate '55000' then denied:=true; end;
  if not denied then raise exception 'accepted text was changed'; end if;
  denied:=false;
  begin perform public.regenerate_sale_contract(c.sale_id);
  exception when invalid_parameter_value then denied:=true; end;
  if not denied then raise exception 'accepted text was regenerated'; end if;
end$$;
select 'QA_CONTRACT: creditor roles, missing address, exact amounts, schedule, pending acceptance, integrity and immutability passed';
