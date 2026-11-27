-- requires: payment-method-exclusivity.sql
do $$
declare
  v_store uuid:=current_setting('qa.payments.store')::uuid;
  v_owner uuid:=current_setting('qa.payments.owner')::uuid;
  v_sale uuid:=current_setting('qa.payments.sale')::uuid;
  v_app uuid:=current_setting('qa.payments.app')::uuid;
  v_staff uuid:=gen_random_uuid(); v_other uuid:=gen_random_uuid();
  v_month date:=date_trunc('month',now() at time zone 'America/Sao_Paulo')::date;
  v_start timestamptz:=v_month::timestamp at time zone 'America/Sao_Paulo';
  v_result jsonb;
begin
  insert into auth.users(id,email) values(v_staff,v_staff||'@example.invalid');
  insert into public.user_memberships(user_id,store_id,role,staff_profile,staff_permissions)
    values(v_staff,v_store,'store_staff','vendedor','{"financeiro_ler":true}'::jsonb);
  insert into public.stores(id,name,slug) values(v_other,'Other synthetic store','unit-goal-other-'||v_other);
  update public.sales set created_at=v_start where id=v_sale;
  insert into public.store_goals(store_id,month,user_id,target_cents,created_by) values
    (v_store,v_month,null,11000,v_owner),(v_store,v_month,v_staff,55500,v_owner),(v_other,v_month,null,945000,v_owner);
  insert into public.application_decisions(store_id,application_id,operator_id,action,created_at)
    values(v_store,v_app,v_owner,'rejected',v_start),(v_store,v_app,v_owner,'needs_information',v_start),
      (v_store,v_app,v_owner,'rejected',v_start-interval '1 second');
  insert into public.application_decisions(store_id,application_id,operator_id,action,created_at,approved_sale_amount_cents,
    approved_entry_cents,approved_installment_count,approved_installment_cents,approved_addon_rate_bps,approved_total_installments_cents,approved_payment_frequency,valid_until)
    values(v_store,v_app,v_owner,'approved',v_start,10000,0,2,5000,0,10000,'monthly',v_month+10);

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  set local role authenticated;
  v_result:=public.store_unit_goals(v_month);
  if v_result is distinct from '{"sales_cents":10000,"target_sales_cents":11000,"decided":2,"approved":1,"target_approval_bps":null}'::jsonb then
    raise exception 'wrong month, missing legacy unit goal or disclosed ranking: %',v_result; end if;
  if not public.save_store_unit_goals(v_store,v_month,20000,6000,11000,null)
    or not public.save_store_unit_goals(v_store,v_month,20000,6000,11000,null) then raise exception 'safe goal retry rejected'; end if;
  begin perform public.save_store_unit_goals(v_store,v_month,21000,7000,11000,null);
    raise exception 'stale goal overwrote latest state'; exception when sqlstate 'P4092' then null; end;
  begin perform public.save_store_unit_goals(v_other,v_month,25000,6000,null,null);
    raise exception 'goals saved in another unit'; exception when insufficient_privilege then null; end;
  begin perform public.save_store_unit_goals(v_store,(v_month-interval '1 month')::date,20000,6000,null,null);
    raise exception 'closed goal was changed retroactively'; exception when invalid_parameter_value then null; end;
  if not public.save_store_unit_goals(v_store,v_month,null,6000,20000,6000) then raise exception 'could not remove only the sales goal'; end if;
  if public.store_unit_goals(v_month)->'target_sales_cents' is distinct from 'null'::jsonb
    or public.store_unit_goals(v_month)->>'target_approval_bps' is distinct from '6000' then raise exception 'goals were not independent'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_staff,'aal','aal2')::text,true);
  if public.store_unit_goals(v_month)->>'target_approval_bps' is distinct from '6000' then raise exception 'finance reader lost unit approval goals'; end if;
  begin perform public.save_store_unit_goals(v_store,v_month,100,0,null,6000);
    raise exception 'finance reader could change goals'; exception when insufficient_privilege then null; end;
  reset role;
  if (select count(*) from public.audit_events where event_type='store_unit_goal.changed' and store_id=v_store)<>2 then raise exception 'unexpected goal audit count'; end if;
  if (select target_cents from public.store_goals where store_id=v_store and user_id=v_staff and month=v_month)<>55500 then raise exception 'personal legacy goal changed'; end if;
end;
$$;
