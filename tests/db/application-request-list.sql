-- requires: store-agenda.sql
-- requires: operator-task-queue.sql
-- Synthetic requests exceed the former cap in both panels.
select set_config('qa.request_list.old', gen_random_uuid()::text, true);
insert into public.applications
  (id, store_id, customer_id, request_key, protocol, status, proposed_sale_amount_cents, proposed_installment_count,
   proposed_installment_cents, proposed_first_due_on, created_by, created_at, submitted_at, consent_at)
select case when n = 0 then current_setting('qa.request_list.old')::uuid else gen_random_uuid() end,
  current_setting('qa.ag.store')::uuid, current_setting('qa.ag.customer')::uuid, gen_random_uuid(), 'QA-REQUEST-LIST-' || n,
  case when n = 0 then 'needs_information' else 'submitted' end,
  10000+n, 1, 10000+n, current_date+30, current_setting('qa.ag.admin')::uuid,
  case when n = 0 then '2020-01-02 01:30:00+00'::timestamptz else now()-interval '1 day' end,
  case when n = 0 then '2020-01-02 01:30:00+00'::timestamptz else now()-interval '1 day' end, now()
from generate_series(0, 10050) n;

-- A pending sale in the selected store and an accepted one elsewhere exercise both contract filters.
update public.applications set status = 'sale_completed', consent_at = coalesce(consent_at, now()) where id = current_setting('qa.ag.app')::uuid;
insert into public.sale_contracts (store_id, sale_id, template_version, body, body_sha256)
values (current_setting('qa.ag.store')::uuid, current_setting('qa.ag.sale')::uuid, 1, 'QA own pending contract', repeat('a', 64))
on conflict (sale_id) do nothing;

select set_config('qa.request_list.foreign_sale', gen_random_uuid()::text, true);
with customer as (
  insert into public.customers (store_id, full_name, cpf, phone, email, created_by)
  values (current_setting('qa.ag.other_store')::uuid, 'Cliente QA em outra loja', '19100000009',
    '11900000009', 'application-list-foreign@example.invalid', current_setting('qa.ag.other_admin')::uuid)
  returning id, store_id, created_by
), application as (
  insert into public.applications
    (store_id, customer_id, request_key, status, proposed_sale_amount_cents, proposed_installment_count,
     proposed_installment_cents, proposed_first_due_on, created_by, submitted_at, consent_at)
  select store_id, id, gen_random_uuid(), 'sale_completed', 10000, 1, 10000, current_date+30, created_by,
    now()-interval '1 day', now()
  from customer
  returning id, store_id, created_by
)
insert into public.sales (id, store_id, application_id, sale_amount_cents, entry_cents, installment_count,
  installment_cents, total_installments_cents, created_by)
select current_setting('qa.request_list.foreign_sale')::uuid, store_id, id, 10000, 0, 1, 10000, 10000, created_by
from application;

insert into public.sale_contracts (store_id, sale_id, template_version, body, body_sha256, status,
  accepted_at, accepted_name, accepted_sha256, accepted_pdf_sha256, accepted_pdf_path, accepted_channel)
values (current_setting('qa.ag.other_store')::uuid, current_setting('qa.request_list.foreign_sale')::uuid,
  1, 'QA foreign accepted contract', repeat('b', 64), 'accepted', now(), 'QA acceptance', repeat('b', 64),
  repeat('c', 64), current_setting('qa.request_list.foreign_sale') || '/' || gen_random_uuid()::text || '.pdf', 'customer_session');


select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.admin'),'aal','aal2')::text,true);
set local role authenticated;
do $$
declare
  p jsonb;
begin
  p := public.application_request_list(p_statuses => array['needs_information'],
    p_from => date '2020-01-01', p_to => date '2020-01-01');
  if p->>'count' is distinct from '1' or p->'items'->0->>'id' is distinct from current_setting('qa.request_list.old') then
    raise exception 'older document request was not found on the correct São Paulo day';
  end if;
  p := public.application_request_list(p_statuses => array['submitted'], p_page => 99999, p_order => 'valor');
  if p->>'count' is distinct from '10050' or p->>'page' is distinct from '201' or jsonb_array_length(p->'items') is distinct from 50
     or p->'items'->0->>'proposed_sale_amount_cents' is distinct from '10050' or p->'status_counts'->>'needs_information' is distinct from '1' then
    raise exception 'store paging or full-filter chip counts failed';
  end if;
  p := public.application_request_list(p_statuses => array['needs_information'], p_export => true);
  if jsonb_array_length(p->'items') is distinct from 1 or p->'items'->0->>'id' is distinct from current_setting('qa.request_list.old') then
    raise exception 'export widened the status filter';
  end if;
  p := public.application_request_list(p_statuses => array['sale_completed'], p_pending_contract => true);
  if p->>'count' is distinct from '1' or p->'items'->0->>'contract_status' is distinct from 'pending'
     or p->'items'->0->>'sale_status' is distinct from 'active'
     or p->'items'->0->>'id' is distinct from current_setting('qa.ag.app') then
    raise exception 'pending contract filter lost the visible sale or admitted another unit';
  end if;
  begin
    perform public.application_request_list(p_store_id => current_setting('qa.ag.other_store')::uuid);
    raise exception 'store could query outside the active unit';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.application_request_list(p_operator => true);
    raise exception 'store could use the operator list';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.seller'),'aal','aal2')::text,true);
set local role authenticated;
do $$
begin
  if public.application_request_list(p_statuses => array['submitted'])->>'count' is distinct from '0' then
    raise exception 'store seller saw another author in own-only store';
  end if;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.tq.a'),'aal','aal2')::text,true);
set local role authenticated;
do $$
declare
  p jsonb;
begin
  p := public.application_request_list(p_operator => true, p_query => 'Agenda QA', p_statuses => array['submitted'],
    p_store_id => current_setting('qa.ag.store')::uuid, p_page => 2);
  if p->>'count' is distinct from '10050' or p->>'page' is distinct from '2' or jsonb_array_length(p->'items') is distinct from 50 then
    raise exception 'operator could not page requests found only by store name';
  end if;
  if p->'current_funnel'->>0 is distinct from '10050' or p->'current_funnel'->>2 is distinct from '0' then
    raise exception 'operator funnel did not use the same store and search population';
  end if;
  p := public.application_request_list(p_operator => true, p_query => 'Agenda QA');
  if p->'current_funnel'->>0 is distinct from '10051' or p->'current_funnel'->>2 is distinct from '1' then
    raise exception 'operator funnel missed a matching accepted contract';
  end if;
  p := public.application_request_list(p_operator => true, p_query => 'Agenda QA', p_statuses => array['needs_information'],
    p_store_id => current_setting('qa.ag.store')::uuid, p_export => true);
  if jsonb_array_length(p->'items') is distinct from 1 or p->'items'->0->>'id' is distinct from current_setting('qa.request_list.old') then
    raise exception 'operator CSV lost an old result found only by store name';
  end if;
end $$;
reset role;
select 'QA_APPLICATION_REQUEST_LIST_PASS';
