-- requires: store-agenda.sql
insert into public.store_branch_access(user_id,store_id,role,staff_profile)
values(current_setting('qa.ag.other_admin')::uuid,current_setting('qa.ag.store')::uuid,'store_staff','vendedor');

insert into public.applications(store_id,customer_id,created_by,request_key,status,proposed_sale_amount_cents,
  proposed_installment_count,proposed_installment_cents,proposed_first_due_on,consent_at,submitted_at)
values(current_setting('qa.ag.store')::uuid,current_setting('qa.ag.customer')::uuid,current_setting('qa.ag.other_admin')::uuid,
  gen_random_uuid(),'submitted',10000,1,10000,current_date+10,now(),now());

set local role authenticated;
do $$
declare v_person uuid := current_setting('qa.ag.other_admin')::uuid;
  v_admin uuid := current_setting('qa.ag.admin')::uuid;
  v_store uuid := current_setting('qa.ag.store')::uuid;
  v_seller uuid := current_setting('qa.ag.seller')::uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_admin,'aal','aal2')::text,true);
  if not exists(select 1 from public.store_reporting_team('funnel') t where t.user_id=v_person and t.email is null) then
    raise exception 'funnel omitted the linked seller or disclosed email';
  end if;
  if not exists(select 1 from public.store_team_performance(v_today,v_today) p where p.user_id=v_person and p.role='store_staff' and p.applications=1) then
    raise exception 'performance omitted the linked seller or reported the wrong unit role';
  end if;
  insert into public.store_goals(store_id,user_id,month,target_cents,created_by)
  values(v_store,v_person,date_trunc('month',v_today)::date,10000,v_admin);
  if not public.record_data_export('loja/desempenho',array['periodo','ordem'],1) then raise exception 'admin CSV not audited'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_seller,'aal','aal2')::text,true);
  if (select count(*) from public.store_reporting_team('funnel'))<>1
    or not exists(select 1 from public.store_reporting_team('funnel') t where t.user_id=v_seller) then
    raise exception 'own-only seller saw another profile';
  end if;
  begin
    perform public.record_data_export('loja/desempenho',array['periodo'],1);
    raise exception 'seller exported another seller performance';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;
