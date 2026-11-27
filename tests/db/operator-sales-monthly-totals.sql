-- requires: store-delivery-isolation.sql
set local timezone='Pacific/Kiritimati';

insert into auth.users(id,email) values ('99000000-0000-4000-8000-000000000061','monthly-sales@qa.invalid');
insert into public.user_memberships(user_id,role,operator_role) values ('99000000-0000-4000-8000-000000000061','operator','analyst');
update public.sales set created_at=(date_trunc('month',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')-interval '1 second'
where id=current_setting('qa.delivery.sale_a')::uuid;
update public.sales
set created_at=date_trunc('month',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo',
    cancellation_pending_at=now(),status='cancelled'
where id=current_setting('qa.delivery.sale_b')::uuid;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000061","role":"authenticated","aal":"aal2"}',true);
do $$
declare
  v_store_a uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_store_b uuid:=current_setting('qa.delivery.store_b')::uuid;
  v_month date:=date_trunc('month',now() at time zone 'America/Sao_Paulo')::date;
  v_store uuid;
  v_months integer;
  v_narrow jsonb;
  v_full jsonb;
begin
  foreach v_store in array array[null::uuid,v_store_a,v_store_b] loop
    foreach v_months in array array[1,2,null::integer,100] loop
      select jsonb_agg(to_jsonb(r) order by r.month) into v_narrow
      from public.operator_sales_monthly_totals(v_months,v_store) r;
      select jsonb_agg(jsonb_build_object('month',r.month,'sold_cents',r.sold_cents) order by r.month) into v_full
      from public.operator_monthly_series(v_months,v_store) r;
      if v_narrow is distinct from v_full then raise exception 'sales totals differ for month count %, store scope %',v_months,v_store; end if;
    end loop;
  end loop;
  if (select array_agg(r.sold_cents order by r.month) from public.operator_sales_monthly_totals(2,null) r)
       is distinct from array[10000::bigint,0::bigint]
    or (select r.month from public.operator_sales_monthly_totals(1,v_store_a) r) is distinct from v_month then
    raise exception 'sales month changed at Brasília midnight or counted a cancelled sale';
  end if;
end;
$$;

select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000061","role":"authenticated","aal":"aal1"}',true);
do $$begin
  begin
    perform public.operator_sales_monthly_totals();
    raise exception 'operator without second factor read sales totals';
  exception when insufficient_privilege then null;
  end;
end$$;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.delivery.user_a'),'role','authenticated','aal','aal2')::text,true);
do $$begin
  begin
    perform public.operator_sales_monthly_totals(2,current_setting('qa.delivery.store_b')::uuid);
    raise exception 'store session read operator sales totals';
  exception when insufficient_privilege then null;
  end;
end$$;
reset role;
do $$begin
  if has_function_privilege('anon','public.operator_sales_monthly_totals(integer,uuid)','execute')
    or has_function_privilege('service_role','public.operator_sales_monthly_totals(integer,uuid)','execute') then
    raise exception 'sales totals exposed outside operator sessions';
  end if;
end$$;
