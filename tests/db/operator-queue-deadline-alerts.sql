-- requires: store-modules.sql
update public.platform_settings set response_target_minutes=30 where singleton;
update public.applications set status='submitted',submitted_at=now()-interval '40 minutes',consent_at=now()-interval '41 minutes'
where id=current_setting('qa.sm.app')::uuid;
insert into public.support_tickets(store_id,subject,priority,status,created_by,paused_until)
values
  (current_setting('qa.sm.store_a')::uuid,'Critico alerta QA','critica','open',current_setting('qa.sm.user_a')::uuid,null),
  (current_setting('qa.sm.store_a')::uuid,'Pausado alerta QA','critica','open',current_setting('qa.sm.user_a')::uuid,now()+interval '1 day'),
  (current_setting('qa.sm.store_a')::uuid,'Respondido alerta QA','critica','answered',current_setting('qa.sm.user_a')::uuid,null);
insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents,status)
values(current_setting('qa.sm.store_a')::uuid,current_setting('qa.sm.sale')::uuid,1,(now() at time zone 'America/Sao_Paulo')::date-3,10000,'issued');
insert into public.collection_contacts(store_id,sale_id,channel,outcome,promised_on,created_by)
values(current_setting('qa.sm.store_a')::uuid,current_setting('qa.sm.sale')::uuid,'phone','callback',(now() at time zone 'America/Sao_Paulo')::date-1,
  current_setting('qa.sm.operator')::uuid);

do $$declare v_now jsonb; v_after jsonb; begin
  v_now:=private.operator_queue_deadline_counts(now());
  v_after:=private.operator_queue_deadline_counts(now()+interval '2 hours');
  if (v_now->>'credit')::integer is distinct from 1 or (v_now->>'support')::integer is distinct from 0
    or (v_now->>'collection')::integer is distinct from 1 or (v_after->>'support')::integer is distinct from 1 then
    raise exception 'deadline or pause rule diverged: now % after %',v_now,v_after;
  end if;
end $$;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.operator'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare v jsonb; begin
  v:=public.operator_queue_deadline_alerts();
  if (v->>'collection')::integer is distinct from 1 or (v->>'credit')::integer is distinct from 1 then
    raise exception 'the administrator could not read queue alerts: %',v;
  end if;
end $$;
reset role;

insert into public.collection_contacts(store_id,sale_id,channel,outcome,created_by,created_at)
values(current_setting('qa.sm.store_a')::uuid,current_setting('qa.sm.sale')::uuid,'phone','no_answer',current_setting('qa.sm.operator')::uuid,now()+interval '1 second');
do $$begin
  if (private.operator_queue_deadline_counts(now()+interval '2 seconds')->>'collection')::integer is distinct from 0 then
    raise exception 'a superseded callback stayed in the queue summary';
  end if;
end $$;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_a'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
  begin
    perform public.operator_queue_deadline_alerts();
    raise exception 'store member accessed operator queue totals';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
