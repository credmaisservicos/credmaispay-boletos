do $$
declare k text;
begin
  foreach k in array array['store','other','seller','request','failed','id'] loop
    perform set_config('qa.draft.'||k,gen_random_uuid()::text,true);
  end loop;
end;
$$;
insert into auth.users(id,email) values(current_setting('qa.draft.seller')::uuid,'draft-seller@example.invalid');
insert into public.stores(id,name,slug) values
(current_setting('qa.draft.store')::uuid,'Draft QA','atomic-draft-qa'),
(current_setting('qa.draft.other')::uuid,'Other Draft QA','other-atomic-draft-qa');
insert into public.user_memberships(user_id,store_id,role,staff_profile,staff_permissions)
values(current_setting('qa.draft.seller')::uuid,current_setting('qa.draft.store')::uuid,'store_staff','vendedor',
  '{"propostas_criar":true,"propostas_ler":true,"clientes_ler":true,"clientes_editar":false}');
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',current_setting('qa.draft.seller'))::text,true);
set local role authenticated;
do $$
declare
  v_store uuid:=current_setting('qa.draft.store')::uuid;
  v_request uuid:=current_setting('qa.draft.request')::uuid;
  v_failed uuid:=current_setting('qa.draft.failed')::uuid;
  v_customer jsonb:='{"cpf":"52998224725","full_name":"Draft QA Customer","phone":"11988887777","email":"draft-customer@example.invalid"}';
  v_application jsonb:=jsonb_build_object('proposed_sale_amount_cents',10000,'proposed_entry_cents',0,
    'proposed_installment_count',2,'proposed_installment_cents',6000,'proposed_payment_frequency','monthly',
    'proposed_first_due_on',current_date+30,'customer_waiting',false);
  v_id uuid;
begin
  begin
    perform public.save_store_application_draft(v_failed,v_customer,
      v_application||jsonb_build_object('product_id',gen_random_uuid()),'[]'::jsonb);
    raise exception 'invalid application was saved';
  exception when foreign_key_violation then null; end;
  if exists(select 1 from public.customers where cpf=v_customer->>'cpf') then
    raise exception 'application constraint failure left a customer outside the transaction';
  end if;

  begin
    perform public.save_store_application_draft(v_failed,v_customer,v_application,'[{"category":"moradia","monthly_cents":-1}]'::jsonb);
    raise exception 'invalid expenses were saved';
  exception when sqlstate 'P0S03' then null; end;
  if exists(select 1 from public.customers where cpf=v_customer->>'cpf')
    or exists(select 1 from public.applications where request_key=v_failed) then
    raise exception 'expense failure left a customer or an application outside the transaction';
  end if;

  v_id:=public.save_store_application_draft(v_request,v_customer,v_application,'[{"category":"moradia","monthly_cents":1234}]'::jsonb);
  perform set_config('qa.draft.id',v_id::text,true);
  if not exists(select 1 from public.applications a join public.customers c on c.id=a.customer_id
    join public.application_declared_expenses e on e.application_id=a.id
    where a.id=v_id and c.store_id=v_store and e.monthly_cents=1234) then
    raise exception 'valid draft did not persist its three records';
  end if;

  if public.save_store_application_draft(v_request,v_customer||'{"full_name":"Forbidden edit"}',v_application,
    '[{"category":"moradia","monthly_cents":5678}]'::jsonb,v_id,'draft') is distinct from v_id then
    raise exception 'saving existing draft changed its identity';
  end if;
  if not exists(select 1 from public.customers where cpf=v_customer->>'cpf' and full_name='Draft QA Customer')
    or not exists(select 1 from public.application_declared_expenses where application_id=v_id and monthly_cents=5678) then
    raise exception 'draft update modified customer without permission or failed to update expenses';
  end if;
  begin
    perform public.save_store_application_draft(v_request,v_customer,v_application,'[]'::jsonb,v_id,'needs_information');
    raise exception 'changed draft status accepted a stale save';
  exception when sqlstate 'P0S01' then null; end;
end;
$$;
reset role;
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.draft.other'))::text,true);
set local role authenticated;
do $$
begin
  begin
    perform public.save_store_application_draft(current_setting('qa.draft.request')::uuid,'{}','{}','[]');
    raise exception 'unauthorized unit accepted a draft RPC';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;
