-- requires: store-delivery-isolation.sql
set local timezone = 'Pacific/Kiritimati';

insert into auth.users(id,email) values ('99000000-0000-4000-8000-000000000053','directory-snapshot@qa.invalid');
insert into public.user_memberships(user_id,role,operator_role) values ('99000000-0000-4000-8000-000000000053','operator','analyst');
insert into public.stores(name,slug)
select 'Directory QA '||n, 'directory-qa-'||n from generate_series(1,1001) n;

update public.sales set
  created_at = (((now() at time zone 'America/Sao_Paulo')::date - 30)::timestamp at time zone 'America/Sao_Paulo')
    - case when id=current_setting('qa.delivery.sale_b')::uuid then interval '0' else interval '1 second' end,
  cancellation_pending_at = case when id=current_setting('qa.delivery.sale_b')::uuid then now() end,
  status = case when id=current_setting('qa.delivery.sale_b')::uuid then 'cancelled' else status end
where id in (current_setting('qa.delivery.sale_a')::uuid,current_setting('qa.delivery.sale_b')::uuid);
update public.applications set status='in_review',submitted_at=now()
where id=current_setting('qa.delivery.app_a')::uuid;

insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents,status,paid_at)
select current_setting('qa.delivery.store_a')::uuid,current_setting('qa.delivery.sale_a')::uuid,
  n,(now() at time zone 'America/Sao_Paulo')::date+days,cents,status,case when status='paid' then now() end
from (values (1,-1,1000,'issued'),(2,0,2000,'sent'),(3,1,3000,'scheduled'),(4,-1,4000,'paid'),(5,-1,5000,'cancelled'))
  as parts(n,days,cents,status);

insert into public.store_fees(store_id,kind,reference_month,due_on,amount_cents,created_at)
select id,'setup','2020-01-01','2020-01-02',1000,'2020-01-01T12:00:00Z'
from public.stores where id in (current_setting('qa.delivery.store_a')::uuid,current_setting('qa.delivery.store_b')::uuid);
update public.stores set active=false where id=current_setting('qa.delivery.store_b')::uuid;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000053","role":"authenticated","aal":"aal2"}',true);
do $$
declare
  v_since date := (now() at time zone 'America/Sao_Paulo')::date - 30;
  v_snapshot jsonb := public.operator_store_directory_snapshot(v_since);
  v_old jsonb;
  v_a jsonb;
  v_b jsonb;
begin
  with numbered as (
    select id,(row_number() over (order by id)-1)/500 as batch from public.stores
  ), batches as (
    select array_agg(id) as ids from numbered group by batch
  )
  select jsonb_agg(to_jsonb(m) order by m.store_id) into v_old from batches b
  cross join lateral public.operator_store_directory_metrics(b.ids,v_since) m;

  if jsonb_array_length(v_snapshot)<1003 or v_snapshot is distinct from v_old then
    raise exception 'snapshot differs from complete legacy aggregate';
  end if;
  select value into strict v_a from jsonb_array_elements(v_snapshot)
    where value->>'store_id'=current_setting('qa.delivery.store_a');
  select value into strict v_b from jsonb_array_elements(v_snapshot)
    where value->>'store_id'=current_setting('qa.delivery.store_b');
  if not (v_a @> '{"sold_cents":0,"open_cents":6000,"overdue_cents":1000,"open_count":1,"blocked":true}'
    and v_b @> '{"sold_cents":10000,"open_cents":0,"overdue_cents":0,"open_count":0,"blocked":false}') then
    raise exception 'unexpected cutoff, status or billing semantics: %, %',v_a,v_b;
  end if;
end;
$$;

select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000053","role":"authenticated","aal":"aal1"}',true);
do $$begin
  begin
    perform public.operator_store_directory_snapshot(current_date);
    raise exception 'operator without second factor reached snapshot';
  exception when insufficient_privilege then null;
  end;
end$$;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.delivery.user_a'),'role','authenticated','aal','aal2')::text,true);
do $$begin
  begin
    perform public.operator_store_directory_snapshot(current_date);
    raise exception 'store reached operator snapshot';
  exception when insufficient_privilege then null;
  end;
end$$;
reset role;
do $$begin
  if has_function_privilege('anon','public.operator_store_directory_snapshot(date)','execute')
    or has_function_privilege('service_role','public.operator_store_directory_snapshot(date)','execute') then
    raise exception 'snapshot exposed outside authenticated sessions';
  end if;
end$$;

insert into public.store_fees(store_id,kind,reference_month,due_on,amount_cents,created_at)
select id,case when slug='directory-qa-1000' then 'setup' else 'monthly' end,
  '2020-01-01','2020-01-02',1000,case when slug='directory-qa-1000' then now() else '2020-01-01T12:00:00Z'::timestamptz end
from public.stores where slug in ('directory-qa-1000','directory-qa-1001');
insert into public.store_controls(store_id,unblocked_until,unblock_reason,updated_by)
values(current_setting('qa.delivery.store_a')::uuid,(now() at time zone 'America/Sao_Paulo')::date,
  'Conferência sintética','99000000-0000-4000-8000-000000000053');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000053","role":"authenticated","aal":"aal2"}',true);
do $$
declare v_blocked uuid[]; v_snapshot jsonb;
begin
  select array_agg(store_id order by store_id) into v_blocked from private.operator_blocked_store_ids();
  if v_blocked is distinct from array[current_setting('qa.delivery.store_b')::uuid]
    or public.store_billing_block(current_setting('qa.delivery.store_a')::uuid)
    or not public.store_billing_block(current_setting('qa.delivery.store_b')::uuid) then
    raise exception 'batch billing changed override, new setup grace or monthly fees';
  end if;
  v_snapshot:=public.operator_store_directory_snapshot((now() at time zone 'America/Sao_Paulo')::date-30);
  if exists(select 1 from jsonb_array_elements(v_snapshot) item where item->>'blocked'='true') then
    raise exception 'active status or override lost in directory';
  end if;
end$$;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.delivery.user_a'),'role','authenticated','aal','aal2')::text,true);
do $$begin
  begin
    perform private.operator_blocked_store_ids();
    raise exception 'store reached network billing states';
  exception when insufficient_privilege then null;
  end;
end$$;
reset role;
