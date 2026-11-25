-- requires: store-network-access.sql
select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.operator'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select public.set_store_network_admin(current_setting('qa.net.root')::uuid, current_setting('qa.net.owner')::uuid);
reset role;

-- 03:00 UTC is midnight in Brasília. Unrelated and inactive stores must be absent.
insert into public.store_retail_sales (store_id, request_key, request_fingerprint, payment_method, total_cents, sold_by, paid_at)
select store_id::uuid, gen_random_uuid(), repeat('a', 64), 'pix', cents,
  current_setting('qa.net.owner')::uuid, instant::timestamptz
from (values
  (current_setting('qa.net.root'), 10001, '2026-11-25T03:00:00Z'),
  (current_setting('qa.net.branch'), 20002, '2026-11-26T02:59:59Z'),
  (current_setting('qa.net.branch'), 20004, '2026-11-26T03:00:00Z'),
  (current_setting('qa.net.other'), 40008, '2026-11-25T03:00:00Z'),
  (current_setting('qa.net.inactive'), 80016, '2026-11-25T03:00:00Z')
) fixture(store_id,cents,instant);

select set_config('qa.net.pending_application', gen_random_uuid()::text, true);
select set_config('qa.net.legacy_application', gen_random_uuid()::text, true);
with customer as (
  insert into public.customers(store_id, full_name, cpf, phone, email, created_by)
  values (current_setting('qa.net.branch')::uuid, 'QA Network Customer', '52998224725', '11900000010',
    'qa-network-overview@example.invalid', current_setting('qa.net.owner')::uuid)
  returning id, store_id, created_by
)
insert into public.applications(id, store_id, customer_id, request_key, status, proposed_sale_amount_cents,
  proposed_installment_count, proposed_installment_cents, proposed_first_due_on, created_by, consent_at, created_at)
select v.id, c.store_id, c.id, gen_random_uuid(), v.status, 15000, 1, 15000, '2026-12-25',
  c.created_by, '2026-11-25T12:00:00Z', '2026-11-25T12:00:00Z'
from customer c cross join (values
  (current_setting('qa.net.pending_application')::uuid, 'sale_completed'),
  (current_setting('qa.net.legacy_application')::uuid, 'sale_completed'),
  (gen_random_uuid(), 'submitted')
) v(id, status);

insert into public.sales(store_id, application_id, sale_amount_cents, entry_cents, installment_count,
  installment_cents, total_installments_cents, created_by, created_at, payout_model)
select a.store_id, a.id, 15000, 1000, 1, 14000, 14000, a.created_by, a.created_at,
  case when a.id = current_setting('qa.net.legacy_application')::uuid then 'installments' else 'advance' end
from public.applications a
where a.id in (current_setting('qa.net.pending_application')::uuid, current_setting('qa.net.legacy_application')::uuid);

insert into public.sale_contracts(store_id, sale_id, template_version, body, body_sha256)
select s.store_id, s.id, 1, 'QA pending network contract', repeat('a', 64)
from public.sales s where s.application_id = current_setting('qa.net.pending_application')::uuid;

insert into public.store_payouts(store_id, sale_id, source, amount_cents, gross_cents, commission_cents, status, created_at, completed_at)
select s.store_id, s.id, case when s.payout_model = 'advance' then 'advance' else 'entry' end,
  case when s.payout_model = 'advance' then 14250 else 950 end,
  case when s.payout_model = 'advance' then 15000 else 1000 end,
  case when s.payout_model = 'advance' then 750 else 50 end,
  case when s.payout_model = 'advance' then 'awaiting_approval' else 'completed' end,
  case when s.payout_model = 'advance' then '2026-11-25T12:00:00Z' else '2026-10-25T12:00:00Z' end::timestamptz,
  case when s.payout_model = 'installments' then '2026-11-25T16:00:00Z'::timestamptz end
from public.sales s where s.application_id in (current_setting('qa.net.pending_application')::uuid, current_setting('qa.net.legacy_application')::uuid);

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.owner'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select set_config('request.headers', jsonb_build_object('x-active-store', current_setting('qa.net.branch'))::text, true);
set local role authenticated;
do $$
declare v_data jsonb; v_date date := '2026-11-25';
begin
  v_data := public.store_network_overview(v_date, v_date, null, 'caixa', 'retail', 999);
  if (v_data->>'page')::int is distinct from 1 or (v_data->>'total_count')::int is distinct from 2
    or jsonb_array_length(v_data->'items') <> 2
    or (select sum((t->>'cents')::bigint) from jsonb_array_elements(v_data->'totals') t) is distinct from 30003 then
    raise exception 'network cash scope, exact cents or pagination wrong: %', v_data;
  end if;
  v_data := public.store_network_overview(v_date, v_date, current_setting('qa.net.branch')::uuid, 'balcao', 'pix', 1);
  if (v_data->>'total_count')::int is distinct from 1
    or v_data->'items'->0->>'amount_cents' is distinct from '20002' then
    raise exception 'incorrect branch or end of Brasília day: %', v_data;
  end if;
  v_data := public.store_network_overview(v_date, v_date, null, 'propostas', 'awaiting_signature');
  if v_data->>'total_count' is distinct from '1'
    or v_data->'items'->0->>'detail_id' is distinct from current_setting('qa.net.pending_application') then
    raise exception 'the pending contract was not separated from other completed proposals: %', v_data;
  end if;
  v_data := public.store_network_overview(v_date, v_date, null, 'antecipacoes', null);
  if v_data->>'total_count' is distinct from '1' or v_data->'totals'->0->>'cents' is distinct from '14250'
    or v_data->'totals'->0->>'status' is distinct from 'awaiting_approval' then
    raise exception 'advance mixed with a legacy payout or wrong status: %', v_data;
  end if;
  v_data := public.store_network_overview(v_date, v_date, null, 'repasses', 'completed');
  if v_data->>'total_count' is distinct from '1' or v_data->'items'->0->>'source' is distinct from 'entry'
    or v_data->'items'->0->>'amount_cents' is distinct from '950' then
    raise exception 'confirmed entry payout missing on the credit date: %', v_data;
  end if;
  begin
    perform public.store_network_overview(v_date, v_date, current_setting('qa.net.other')::uuid);
    raise exception 'explicit unrelated store was accepted';
  exception when insufficient_privilege then null;
  end;
end
$$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.local'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
do $$
begin
  begin
    perform public.store_network_overview('2026-11-25', '2026-11-25');
    raise exception 'single branch administrator got a consolidated view';
  exception when insufficient_privilege then null;
  end;
  if has_function_privilege('anon', 'public.store_network_overview(date,date,uuid,text,text,integer)', 'EXECUTE') then
    raise exception 'anonymous can invoke network overview';
  end if;
end
$$;
reset role;
