-- requires: retail-sales-aftersale.sql
do $$
declare
  v_store uuid:=current_setting('qa.retail.store_a')::uuid;
  v_other uuid:=current_setting('qa.retail.store_b')::uuid;
  v_actor uuid:=current_setting('qa.retail.user_a')::uuid;
  v_day date:=(clock_timestamp() at time zone 'America/Sao_Paulo')::date;
  v_open uuid:=gen_random_uuid(); v_supply uuid:=gen_random_uuid(); v_close uuid:=gen_random_uuid();
  v_session uuid; v_event uuid; v_sale uuid; v_report jsonb; v_revision bigint;
  v_items jsonb:=jsonb_build_array(jsonb_build_object('product_id',current_setting('qa.retail.product'),'quantity',1));
begin
  delete from public.store_fees where store_id=v_store and kind='setup';
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_actor,'aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  set local role authenticated;
  v_event:=public.store_cash_register_record(v_store,null,v_open,'open',2000,null,null);
  if public.store_cash_register_record(v_store,null,v_open,'open',2000,null,null) is distinct from v_event then raise exception 'duplicate opening'; end if;
  v_report:=public.store_cash_register(v_day,v_day,1,false);
  v_session:=(v_report->'active'->>'id')::uuid;
  if v_session is null or v_report->'active'->>'expected_cents' is distinct from '2000' then raise exception 'opening included preexisting sales: %',v_report; end if;
  begin perform public.store_cash_register_record(v_store,null,gen_random_uuid(),'open',0,null,null);
    raise exception 'parallel session accepted'; exception when object_not_in_prerequisite_state then null; end;

  v_sale:=public.store_create_retail_sale(gen_random_uuid(),'cash',null,null,v_items);
  perform public.store_create_retail_sale(gen_random_uuid(),'pix',null,null,v_items);
  if (select cash_session_id from public.store_retail_sales where id=v_sale) is distinct from v_session then raise exception 'cash sale not linked'; end if;
  v_report:=public.store_cash_register(v_day,v_day,1,false);
  v_revision:=(v_report->'active'->>'revision')::bigint;
  if v_report->'active'->>'expected_cents' is distinct from '12000' or v_revision<>1 then raise exception 'only paid retail cash should increase physical cash'; end if;

  v_event:=public.store_cash_register_record(v_store,v_session,v_supply,'supply',500,'Troco inicial complementar',null);
  if public.store_cash_register_record(v_store,v_session,v_supply,'supply',500,'Troco inicial complementar',null) is distinct from v_event then raise exception 'duplicate supply'; end if;
  begin perform public.store_cash_register_record(v_store,v_session,v_supply,'supply',600,'Troco inicial complementar',null);
    raise exception 'changed retry accepted'; exception when sqlstate 'P2001' then null; end;
  perform public.store_cash_register_record(v_store,v_session,gen_random_uuid(),'expense',250,'Compra de papel',null);
  perform public.store_cash_register_record(v_store,v_session,gen_random_uuid(),'withdrawal',750,'Transferência ao cofre',null);
  begin perform public.store_cash_register_record(v_store,v_session,gen_random_uuid(),'withdrawal',11501,'Valor maior que a gaveta',null);
    raise exception 'negative drawer accepted'; exception when check_violation then null; end;
  begin perform public.store_cash_register_record(v_store,v_session,v_close,'close',11400,'Quebra na contagem',v_revision);
    raise exception 'stale close accepted'; exception when sqlstate 'P4091' then null; end;
  v_report:=public.store_cash_register(v_day,v_day,1,false);
  v_revision:=(v_report->'active'->>'revision')::bigint;
  if v_report->'active'->>'expected_cents' is distinct from '11500' or v_revision<>4 then raise exception 'invalid physical snapshot: %',v_report; end if;
  begin perform public.store_cash_register_record(v_store,v_session,v_close,'close',11400,null,v_revision);
    raise exception 'unjustified difference accepted'; exception when invalid_parameter_value then null; end;
  v_event:=public.store_cash_register_record(v_store,v_session,v_close,'close',11400,'Quebra na contagem',v_revision);
  if public.store_cash_register_record(v_store,v_session,v_close,'close',11400,'Quebra na contagem',v_revision) is distinct from v_event then raise exception 'duplicate closing'; end if;
  if public.store_cash_register_record(v_store,v_session,v_supply,'supply',500,'Troco inicial complementar',null) is null then raise exception 'closed session retry lost evidence'; end if;
  begin perform public.store_cash_register_record(v_store,v_session,gen_random_uuid(),'expense',100,'Lançamento após fechamento',null);
    raise exception 'late expense accepted'; exception when object_not_in_prerequisite_state then null; end;
  perform public.store_create_retail_sale(gen_random_uuid(),'cash',null,null,v_items);
  v_report:=public.store_cash_register(v_day-1,v_day,1,true);
  if v_report->'active'<>'null'::jsonb or v_report->>'count' is distinct from '6' or jsonb_array_length(v_report->'rows')<>6
    or not exists(select 1 from jsonb_array_elements(v_report->'rows') r where r->>'kind'='close'
      and r->>'amount_cents'='11400' and r->>'expected_cents'='11500' and r->>'difference_cents'='-100') then
    raise exception 'closed statement missing exact snapshot: %',v_report;
  end if;
  if public.store_cash_register(v_day-1,v_day-1,1,false)->>'count' is distinct from '0' then raise exception 'statement ignored period'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.retail.user_b'),'aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_other)::text,true);
  if public.store_cash_register(v_day,v_day,1,true)->>'count' is distinct from '0' then raise exception 'cash events from another unit exposed'; end if;
  begin perform public.store_cash_register_record(v_store,v_session,gen_random_uuid(),'supply',100,'Tentativa fora da unidade',null);
    raise exception 'foreign store change accepted'; exception when insufficient_privilege then null; end;
  reset role;
  if (select count(*) from public.audit_events where store_id=v_store and event_type like 'store_cash.%')<>5 then raise exception 'cash audit not exact under retries'; end if;
end;
$$;
