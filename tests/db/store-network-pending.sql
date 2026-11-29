-- requires: store-network-overview.sql
-- The overview fixture grants the matrix administration and leaves a branch sale with a pending contract.
insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents)
select s.store_id, s.id, 1, current_date - 3, 14000 from public.sales s
where s.application_id = current_setting('qa.net.pending_application')::uuid;
insert into public.support_tickets(store_id,subject,priority,status,created_by)
values (current_setting('qa.net.branch')::uuid,'Resposta QA','normal','answered',current_setting('qa.net.local')::uuid),
       (current_setting('qa.net.other')::uuid,'Outra loja QA','normal','answered',current_setting('qa.net.owner')::uuid);
insert into public.pre_applications(store_id,source,full_name,cpf,phone,consent_at,status) values
  (current_setting('qa.net.root')::uuid,'link','Ficha QA Rede','19000000091','11999999999',now(),'new'),
  (current_setting('qa.net.other')::uuid,'link','Ficha QA Outra','19000000091','11999999999',now(),'new');

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.owner'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select set_config('request.headers', jsonb_build_object('x-active-store', current_setting('qa.net.root'))::text, true);
set local role authenticated;
do $$
declare v jsonb; v_count integer;
begin
  v := public.store_network_pending();
  if exists (select 1 from jsonb_array_elements(v->'counts') c where c->>'store_id' in (current_setting('qa.net.other'), current_setting('qa.net.inactive'))) then
    raise exception 'pending list reached a store outside the network: %', v->'counts';
  end if;
  if not exists (select 1 from jsonb_array_elements(v->'counts') c where c->>'store_id' = current_setting('qa.net.branch') and c->>'kind' = 'contract_pending') then
    raise exception 'branch contract waiting for acceptance is missing: %', v->'counts';
  end if;
  select (c->>'count')::integer into v_count from jsonb_array_elements(v->'counts') c
  where c->>'store_id' = current_setting('qa.net.branch') and c->>'kind' = 'installments_overdue';
  if v_count is distinct from 1 then raise exception 'overdue sale count is %', v_count; end if;
  if not exists (select 1 from jsonb_array_elements(v->'counts') c where c->>'store_id' = current_setting('qa.net.branch') and c->>'kind' = 'support_answered')
    or not exists (select 1 from jsonb_array_elements(v->'counts') c where c->>'store_id' = current_setting('qa.net.root') and c->>'kind' = 'form_waiting') then
    raise exception 'support answer or waiting form is missing: %', v->'counts';
  end if;
  if (select jsonb_array_elements(v->'items')->>'kind' limit 1) <> 'installments_overdue' then
    raise exception 'overdue installments do not come first';
  end if;
  if (select count(*) from jsonb_array_elements(public.store_network_pending(current_setting('qa.net.root')::uuid)->'counts') c
      where c->>'store_id' <> current_setting('qa.net.root')) > 0 then raise exception 'unit filter returned other units'; end if;
  begin
    perform public.store_network_pending(current_setting('qa.net.other')::uuid);
    raise exception 'a foreign unit filter was accepted';
  exception when insufficient_privilege then null;
  end;
end
$$;
reset role;

-- The branch administrator has no network administration.
select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.local'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select set_config('request.headers', '{}', true);
set local role authenticated;
do $$
begin
  perform public.store_network_pending();
  raise exception 'branch admin read the network pending list';
exception when insufficient_privilege then null;
end
$$;
reset role;
