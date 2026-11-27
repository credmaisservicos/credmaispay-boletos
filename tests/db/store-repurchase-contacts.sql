-- requires: store-modules.sql
insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents,status,paid_at,paid_amount_cents)
values(current_setting('qa.sm.store_a')::uuid,current_setting('qa.sm.sale')::uuid,1,current_date-7,5000,'paid',now(),5000);

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_a'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare v_customer uuid:=current_setting('qa.sm.customer_a')::uuid; v_items jsonb; begin
  v_items := public.store_repurchase_list();
  if v_items#>>'{0,customer_id}' is distinct from v_customer::text or (v_items#>>'{0,contacted_at}') is not null then
    raise exception 'eligible customer missing or fabricated contact: %',v_items;
  end if;
  if not public.store_mark_repurchase_contacted(v_customer) or not public.store_mark_repurchase_contacted(v_customer) then raise exception 'contact retries failed'; end if;
  if public.store_repurchase_list()#>>'{0,contacted_at}' is null then raise exception 'contact not visible in the current unit'; end if;
  if not public.record_data_export('loja/recompra',array['filtro','ordem','contato'],1,false,null,'{}') then raise exception 'audit unavailable'; end if;
end $$;
reset role;
do $$begin
  if (select count(*) from public.audit_events where event_type='repurchase.contacted' and store_id=current_setting('qa.sm.store_a')::uuid)<>1 then
    raise exception 'contact was not idempotently audited';
  end if;
  if not exists(select 1 from public.audit_events where event_type='data.exported' and store_id=current_setting('qa.sm.store_a')::uuid
    and details->>'scope'='loja/recompra' and details->'filters' ? 'contato') then raise exception 'missing scoped CSV audit'; end if;
end $$;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_b'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
  if public.store_repurchase_list() is distinct from '[]'::jsonb then raise exception 'foreign contacts leaked';end if;
  begin
    perform public.store_mark_repurchase_contacted(current_setting('qa.sm.customer_a')::uuid);
    raise exception 'foreign contact was marked';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.cashier'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
  begin
    perform public.record_data_export('loja/recompra',array['contato'],1,false,null,'{}');
    raise exception 'cashier exported candidate data';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
