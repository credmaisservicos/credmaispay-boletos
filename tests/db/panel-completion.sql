-- requires: operator-task-queue.sql
-- requires: store-agenda.sql
-- requires: customer-timeline.sql
-- requires: field-goal-results.sql
-- Requires store-agenda.sql, customer-timeline.sql, field-goal-results.sql,
-- and operator-task-queue.sql in the same enclosing ROLLBACK transaction.
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.admin'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;i jsonb;k uuid:=gen_random_uuid();saved uuid;h jsonb;v text;begin
 p:=public.store_agenda_page(1,'Agenda bulk','quotation_contact');i:=p->'items'->0;v:=i->>'version';
 saved:=public.store_agenda_contact('quotation_contact',(i->>'source_id')::uuid,v,k,'Contato com retorno combinado',current_date+3);
 if saved is distinct from public.store_agenda_contact('quotation_contact',(i->>'source_id')::uuid,v,k,'Contato com retorno combinado',current_date+3) then raise exception 'duplicate contact';end if;
 h:=public.store_agenda_contact_history('quotation_contact',(i->>'source_id')::uuid);
 if (h->>'count')::int<>1 or h->'items'->0->>'result'<>'Contato com retorno combinado' then raise exception 'contact history missing';end if;
 if (select next_contact_on from public.store_quotations where id=(i->>'source_id')::uuid)<>current_date+3 then raise exception 'native date unchanged';end if;
 begin perform public.store_agenda_contact('quotation_contact',(i->>'source_id')::uuid,v,gen_random_uuid(),'Stale overwrite',current_date+4);raise exception 'stale overwrite accepted';exception when serialization_failure then null;end;
 begin perform public.store_agenda_contact('quotation_contact',(i->>'source_id')::uuid,v,k,'Different retry',current_date+4);raise exception 'request reused';exception when invalid_parameter_value then null;end;
 perform set_config('qa.panel.quote',i->>'source_id',true);
 p:=public.store_agenda_page(1,'','interest');i:=p->'items'->0;
 perform public.store_agenda_contact('interest',(i->>'source_id')::uuid,i->>'version',gen_random_uuid(),'Interesse contatado',current_date+2);
 if not exists(select 1 from jsonb_array_elements(public.store_agenda_page(1,'','interest','upcoming')->'items')x where x->>'source_id'=i->>'source_id' and x->>'status'='contacted') then raise exception 'contacted interest disappeared';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.other_admin'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
 begin perform public.store_agenda_contact_history('quotation_contact',current_setting('qa.panel.quote')::uuid);raise exception 'cross-store history';exception when insufficient_privilege then null;end;
end$$;
reset role;

set local role anon;
do $$declare p jsonb;i jsonb;n int;begin
 p:=public.customer_timeline_inbox(current_setting('qa.timeline.token'),1,'interesse',true);n:=(p->>'count')::int;i:=p->'items'->0;
 if n<200 then raise exception 'unread filter truncated before pagination';end if;
 if public.customer_timeline_read(current_setting('qa.timeline.foreign'),i->>'id',(i->>'created_at')::timestamptz,true)<>'not_found' then raise exception 'cross-customer read';end if;
 if public.customer_timeline_read(current_setting('qa.timeline.token'),i->>'id',now()-interval '1 year',true)<>'stale' then raise exception 'timestamp not checked';end if;
 if public.customer_timeline_read(current_setting('qa.timeline.token'),i->>'id',(i->>'created_at')::timestamptz,true)<>'ok' then raise exception 'read failed';end if;
 if (public.customer_timeline_inbox(current_setting('qa.timeline.token'),1,'interesse',true)->>'count')::int<>n-1 then raise exception 'read did not remove exact event';end if;
 perform public.customer_timeline_read(current_setting('qa.timeline.token'),i->>'id',(i->>'created_at')::timestamptz,false);
 if (public.customer_timeline_inbox(current_setting('qa.timeline.token'),1,'interesse',true)->>'count')::int<>n then raise exception 'unread failed';end if;
 if exists(select 1 from jsonb_array_elements(public.customer_activity_preferences(current_setting('qa.timeline.token')))pref where pref->>'event_key' like 'timeline:%') then raise exception 'timeline preferences displaced legacy notices';end if;
 if public.customer_timeline_inbox(current_setting('qa.timeline.expired')) is not null then raise exception 'expired session';end if;
end$$;
reset role;

-- Native field fixtures have moved the seller to another team and deactivated it.
update public.field_agents set active=true where user_id=(select id from qa_fg_ids where key='seller');
insert into public.field_commissions(sale_id,agent_id,kind,base_cents,rate_bps,amount_cents,status,created_at)
select s.id,a.id,'sale',10000,123,123,'pending','2026-06-01 03:00Z' from public.sales s join qa_fg_ids app on app.id=s.application_id and app.key='app1' cross join qa_fg_ids a where a.key='seller';
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_fg_ids where key='seller'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;begin
 p:=public.field_commission_statement('2026-06-01');
 if (p->>'count')::int<>1 or (p->>'pending_cents')::int<>123 or p->'items'->0->>'rate_bps'<>'123' then raise exception 'commission values missing';end if;
 if (public.field_commission_statement('2026-05-01')->>'count')::int<>0 then raise exception 'month boundaries';end if;
 begin perform public.field_commission_statement('2026-06-01',1,'',(select id from qa_fg_ids where key='other'));raise exception 'seller accessed others';exception when insufficient_privilege then null;end;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_fg_ids where key='coord'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin if (public.field_commission_statement('2026-06-01')->>'count')::int<>0 then raise exception 'old coordinator retained commission visibility';end if;end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.tq.a'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;n int;begin
 select count(*) into n from public.operator_tasks where done_at is null and due_at<now() and (created_by=auth.uid() or assignee_id=auth.uid());
 p:=public.operator_deadline_summary();if (p->>'overdue')::int<>n then raise exception 'deadline privacy/count mismatch';end if;
end$$;
reset role;
do $$begin
 if has_function_privilege('anon','public.store_agenda_contact(text,uuid,text,uuid,text,date)','execute') or has_function_privilege('authenticated','private.customer_timeline_events(text)','execute') or has_function_privilege('anon','public.field_commission_statement(date,integer,text,uuid)','execute') then raise exception 'invalid ACL';end if;
end$$;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.cashier'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
 begin perform public.store_agenda_contact_history('quotation_contact',current_setting('qa.panel.quote')::uuid);raise exception 'cashier read contacts';exception when insufficient_privilege then null;end;
 begin perform public.operator_deadline_summary();raise exception 'cashier read deadlines';exception when insufficient_privilege then null;end;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.admin'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
 begin perform public.store_agenda_contact('aftersale',current_setting('qa.ag.event')::uuid,repeat('a',32),gen_random_uuid(),'Old followup rescheduling',current_date+4);raise exception 'superseded source rescheduled';exception when object_not_in_prerequisite_state then null;end;
end$$;
reset role;
insert into public.field_commissions(sale_id,agent_id,kind,base_cents,rate_bps,amount_cents,status,created_at,paid_at)
select s.id,a.id,'sale',10000,222,222,case when app.key='before' then 'paid' else 'cancelled' end,'2026-06-15 03:00Z',case when app.key='before' then now() end
from public.sales s join qa_fg_ids app on app.id=s.application_id and app.key in('before','after') cross join qa_fg_ids a where a.key='seller';
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_fg_ids where key='seller'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;begin
 p:=public.field_commission_statement('2026-06-01',1,'paid');
 if (p->>'count')::int<>1 or (p->>'paid_cents')::int<>222 or (p->>'pending_cents')::int<>0 then raise exception 'status totals incorrect';end if;
end$$;
reset role;
select 'QA_PANEL_COMPLETION_PASS';
