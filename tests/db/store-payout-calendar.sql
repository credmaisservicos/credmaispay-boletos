-- requires: payout-search-paging.sql
update public.store_payouts set status='awaiting_approval'
where id=(select payout_id from qa_payout_keys where n=1);
update public.store_payouts set approved_at='2026-11-30T02:59:59Z'
where id=(select payout_id from qa_payout_keys where n=2);
update public.store_payouts set approved_at='2026-11-30T03:00:00Z'
where id=(select payout_id from qa_payout_keys where n=3);
update public.store_payouts set completed_at=case when k.n=1001 then '2026-11-10T02:59:59Z'::timestamptz
  else '2026-11-10T03:00:00Z'::timestamptz end
from qa_payout_keys k where k.n in (1001,1002) and store_payouts.id=k.payout_id;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2',
  'sub',(select id from qa_payout_users where kind='admin_a'))::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.payout.store_a'))::text,true);
set local role authenticated;
do $$
declare
  calendar jsonb;
  credit jsonb;
begin
  calendar:=public.store_payout_calendar(date '2026-11-01');
  if calendar->'landed' is distinct from '[{"day":"2026-11-09","cents":950},{"day":"2026-11-10","cents":193800}]'::jsonb
    or calendar->>'undated_cents' is distinct from '947150' then
    raise exception 'monthly summary lost money, lost rows, or used a UTC boundary';
  end if;
  if calendar->'planning'->0->>'day' is distinct from '2026-11-08'
    or calendar->'planning'->0->>'kind' is distinct from 'awaiting'
    or calendar->'planning'->1->>'day' is distinct from '2026-11-30'
    or calendar->'planning'->1->>'kind' is distinct from 'expected'
    or calendar->'planning'->1->>'first_generated' is distinct from '2026-11-09'
    or calendar->'planning'->1->>'application_id' is distinct from (select app_id::text from qa_payout_keys where n=2) then
    raise exception 'planning calendar lost the approval time, generated date or authorized link';
  end if;
  calendar:=public.store_payout_calendar(date '2026-12-01');
  if calendar->'planning'->0->>'day' is distinct from '2026-12-01' then
    raise exception 'projected credit did not appear in the next local month';
  end if;
  credit:=public.store_payout_credit_page(date '2026-11-10',999);
  if credit->>'count' is distinct from '204' or credit->>'cents' is distinct from '193800'
    or credit->>'page' is distinct from '21' or jsonb_array_length(credit->'rows')<>4
    or credit->'rows'->0->>'application_id' is null then
    raise exception 'day credit filter is not exact or did not clamp to the last actual page';
  end if;
  credit:=public.store_payout_credit_page(date '2026-11-09',1);
  if credit->>'count' is distinct from '1' or credit->'rows'->0->>'id' is distinct from
    (select payout_id::text from qa_payout_keys where n=1001) then
    raise exception 'credit day boundary did not retain the preceding credit';
  end if;
end;
$$;
reset role;

update public.store_payouts set status='completed',completed_at='2026-11-10T15:00:00Z'
where status='pending' and store_id=current_setting('qa.payout.store_a')::uuid;
set local role authenticated;
do $$
declare
  credit jsonb := public.store_payout_credit_page(date '2026-11-10',999);
begin
  if credit->>'count' is distinct from '1203' or credit->>'cents' is distinct from '1142850'
    or credit->>'page' is distinct from '121' or jsonb_array_length(credit->'rows')<>3 then
    raise exception 'credit totals or last page were truncated above 1,000 credits';
  end if;
end;
$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2',
  'sub',(select id from qa_payout_users where kind='seller'))::text,true);
set local role authenticated;
do $$
begin
  begin
    perform public.store_payout_calendar(date '2026-11-01');
    raise exception 'seller gained access to the payout calendar';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.store_payout_credit_page(date '2026-11-10',1);
    raise exception 'seller gained access to the credit day';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2',
  'sub',(select id from qa_payout_users where kind='admin_b'))::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.payout.store_b'))::text,true);
set local role authenticated;
do $$
begin
  if public.store_payout_credit_page(date '2026-11-10',1)->>'count' is distinct from '1' then
    raise exception 'payout credit page crossed units';
  end if;
end;
$$;
reset role;

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
insert into public.store_fees(store_id,kind,reference_month,amount_cents,due_on,created_at)
select id,'setup',billing_start_on,1,current_date-365,now()-interval '365 days'
from public.stores where id=current_setting('qa.payout.store_b')::uuid
on conflict do nothing;
update public.store_fees set status='open',due_on=current_date-365,created_at=now()-interval '365 days',paid_at=null,paid_method=null
where store_id=current_setting('qa.payout.store_b')::uuid and kind='setup';
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2',
  'sub',(select id from qa_payout_users where kind='admin_b'))::text,true);
set local role authenticated;
do $$
begin
  if not public.store_billing_block(current_setting('qa.payout.store_b')::uuid) then
    raise exception 'billing-block fixture is not blocked';
  end if;
  begin
    perform public.store_payout_calendar(date '2026-11-01');
    raise exception 'blocked store read the payout calendar';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.store_payout_credit_page(date '2026-11-10',1);
    raise exception 'blocked store read the credit day';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
