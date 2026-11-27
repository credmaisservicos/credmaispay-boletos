-- requires: store-modules.sql
do $$
declare
  v_store uuid := current_setting('qa.sm.store_a')::uuid;
  v_user uuid := current_setting('qa.sm.user_a')::uuid;
  v_sale uuid := current_setting('qa.sm.sale')::uuid;
  v_app uuid := gen_random_uuid();
  v_next uuid := gen_random_uuid();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,
    proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values(v_app,gen_random_uuid(),v_store,current_setting('qa.sm.customer_a')::uuid,5000,0,1,5000,v_today,v_user,now());
  insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
  values(v_next,v_store,v_app,5000,0,1,5000,5000,v_user);
  insert into public.store_aftersale_events(store_id,sale_id,request_key,kind,scheduled_on,notes,created_by,created_at)
  values(v_store,v_sale,gen_random_uuid(),'in_review',v_today-1,'Acompanhamento sintético em atraso',v_user,now()+interval '1 second'),
    (v_store,v_next,gen_random_uuid(),'delivery_scheduled',v_today,'Entrega sintética prevista para hoje',v_user,now()+interval '2 seconds');
  perform set_config('qa.sm.aftersale_today',v_next::text,true);
end $$;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_a'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;e jsonb; v_id uuid:=current_setting('qa.sm.sale')::uuid;v_today_id uuid:=current_setting('qa.sm.aftersale_today')::uuid;begin
  p:=public.store_aftersales_page('in_review','late',p_page_size=>1,p_id=>v_today_id);
  e:=public.module_export('loja_pos-venda','{"aftersale":"in_review","deadline":"late"}');
  if p->>'total' is distinct from '1' or p#>>'{items,0,id}' is distinct from v_id::text or p#>>'{items,0,deadline_state}' is distinct from 'late'
    or e->'rows' is distinct from p->'items' or e->>'count' is distinct from '1' or p#>>'{focused,id}' is distinct from v_today_id::text then
    raise exception 'pós-venda list/export/focus did not share the stage and deadline: % %',p,e;
  end if;
  if public.store_aftersales_page('','today')#>>'{items,0,id}' is distinct from v_today_id::text
    or (public.store_aftersales_page('','today',p_page=>2,p_page_size=>1)->>'total') is distinct from '1'
    or (public.store_aftersales_page('','upcoming')->>'total') is distinct from '0' then
    raise exception 'the deadline did not filter the correct page in Brasilia';
  end if;
end $$;
reset role;

insert into public.store_aftersale_events(store_id,sale_id,request_key,kind,scheduled_on,notes,created_by,created_at)
values(current_setting('qa.sm.store_a')::uuid,current_setting('qa.sm.sale')::uuid,gen_random_uuid(),'resolved',
  (now() at time zone 'America/Sao_Paulo')::date-1,'Acompanhamento sintético encerrado',current_setting('qa.sm.user_a')::uuid,now()+interval '3 seconds');
set local role authenticated;
do $$begin
  if public.store_aftersales_page('resolved','late')->>'total' is distinct from '0'
    or public.store_aftersales_page('resolved','')->>'total' is distinct from '1' then
    raise exception 'a completed event was treated as a pending deadline';
  end if;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_b'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
  if public.store_aftersales_page('','',p_id=>current_setting('qa.sm.sale')::uuid)->'focused' is distinct from 'null'::jsonb
    or public.module_export('loja_pos-venda','{"deadline":"today"}')->>'count' is distinct from '0' then
    raise exception 'aftersale filters or export leaked across units';
  end if;
end $$;
reset role;
