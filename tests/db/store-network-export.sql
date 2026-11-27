-- requires: store-network-overview.sql

insert into public.application_decisions(store_id,application_id,operator_id,action,created_at,
  approved_sale_amount_cents,approved_entry_cents,approved_installment_count,approved_installment_cents,
  approved_addon_rate_bps,approved_total_installments_cents,approved_payment_frequency,valid_until)
values(current_setting('qa.net.branch')::uuid,current_setting('qa.net.legacy_application')::uuid,
  current_setting('qa.net.operator')::uuid,'approved','2026-11-25T14:00:00Z',15000,1000,1,14000,0,14000,'monthly','2026-12-25');

insert into public.application_decisions(store_id,application_id,operator_id,action,created_at)
select a.store_id,a.id,current_setting('qa.net.operator')::uuid,v.action,v.occurred_at
from public.applications a cross join (values
  ('needs_information','2026-11-25T12:30:00Z'::timestamptz),('rejected','2026-11-25T16:30:00Z'::timestamptz),
  ('rejected','2026-11-26T03:00:00Z'::timestamptz)) v(action,occurred_at)
where a.store_id=current_setting('qa.net.branch')::uuid and a.status='submitted';

select set_config('qa.net.late_on',((now() at time zone 'America/Sao_Paulo')::date-1)::text,true);
insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents)
select s.store_id,s.id,1,current_setting('qa.net.late_on')::date,14000
from public.sales s where s.application_id=current_setting('qa.net.legacy_application')::uuid;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.owner'),'role','authenticated','aal','aal2')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.net.branch'))::text,true);
set local role authenticated;
do $$
declare
  v_date date:='2026-11-25';
  v_late_on date:=current_setting('qa.net.late_on')::date;
  v_branch uuid:=current_setting('qa.net.branch')::uuid;
  v_root uuid:=current_setting('qa.net.root')::uuid;
  v_other uuid:=current_setting('qa.net.other')::uuid;
  v_inactive uuid:=current_setting('qa.net.inactive')::uuid;
  v_data jsonb;
  v_row jsonb;
begin
  v_data:=public.store_network_comparison(v_date,v_date);
  if jsonb_array_length(v_data)<>2 or v_data->0->>'store_id' is distinct from v_root::text
    or v_data->0->>'retail_cents' is distinct from '10001' or v_data->1->>'store_id' is distinct from v_branch::text then
    raise exception 'comparison outside the network scope or omitted the matrix: %',v_data;
  end if;
  v_row:=v_data->1;
  if v_row->>'retail_cents' is distinct from '20002' or v_row->>'sale_cents' is distinct from '30000'
    or v_row->>'decided_count' is distinct from '2' or v_row->>'approved_count' is distinct from '1'
    or v_row->>'advance_count' is distinct from '0' then
    raise exception 'comparison totals, Brasília boundary, or final decision denominator incorrect: %',v_row;
  end if;
  if public.store_network_comparison(v_late_on,v_late_on,v_branch)->0->>'late_sales' is distinct from '1'
    or public.store_network_comparison(v_late_on-1,v_late_on-1,v_branch)->0->>'late_sales' is distinct from '0' then
    raise exception 'informational overdue is not restricted to open installments in the period';
  end if;
  if public.export_store_network(v_date,v_date,v_branch,'csv')->'rows' is distinct from jsonb_build_array(v_row) then
    raise exception 'filtered CSV diverged from the displayed comparison';
  end if;
  v_data:=public.export_store_network(v_date,v_date,null,'ofx');
  if v_data->>'network' is distinct from 'true' or v_data->>'account_id' is distinct from v_root::text
    or v_data->>'starts_at' is distinct from '20261125030000' or v_data->>'ends_at' is distinct from '20261126025959'
    or jsonb_array_length(v_data->'rows')<>1 or v_data->'rows'->0->>'source' is distinct from 'entry'
    or v_data->'rows'->0->>'amount_cents' is distinct from '950' or v_data->'rows'->0->>'store_id' is distinct from v_branch::text
    or v_data::text like '%QA Network Customer%' then
    raise exception 'OFX included a pending/foreign credit, PII or ignored the credit date: %',v_data;
  end if;
  if public.export_store_network(v_date,v_date,v_root,'ofx')->'rows' is distinct from '[]'::jsonb then
    raise exception 'single-unit OFX returned another unit credit';
  end if;
  begin
    perform public.export_store_network(v_date,v_date,v_other,'csv');
    raise exception 'unrelated store accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.store_network_comparison(v_date,v_date,v_inactive);
    raise exception 'inactive branch accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.export_store_network(v_date,v_date-1,v_root,'ofx');
    raise exception 'inverted date accepted';
  exception when invalid_parameter_value then null;
  end;
end;
$$;
reset role;

do $$
begin
  if (select count(*) from public.audit_events where actor_id=current_setting('qa.net.owner')::uuid
    and store_id=current_setting('qa.net.root')::uuid and event_type='data.exported' and details->>'scope'='unidades/rede')<>3
    or not exists(select 1 from public.audit_events where actor_id=current_setting('qa.net.owner')::uuid and event_type='data.exported'
      and details @> jsonb_build_object('scope','unidades/rede','format','csv','from','2026-11-25','to','2026-11-25',
        'unit_id',current_setting('qa.net.branch'),'row_count',1)) then
    raise exception 'export audit missing scope, filters, actor or row count';
  end if;
  if has_function_privilege('anon','public.store_network_comparison(date,date,uuid)','EXECUTE')
    or has_function_privilege('anon','public.export_store_network(date,date,uuid,text)','EXECUTE') then
    raise exception 'anonymous network report execution';
  end if;
end;
$$;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.local'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
begin
  begin
    perform public.export_store_network('2026-11-25','2026-11-25',current_setting('qa.net.branch')::uuid,'ofx');
    raise exception 'branch administrator opened the network export';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
