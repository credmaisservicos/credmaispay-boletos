-- requires: store-agenda.sql
-- requires: field-goal-results.sql
-- Uses only synthetic IDs from the preceding three fixtures, in the same rollback transaction.
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.admin'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;s jsonb;begin
 s:=public.store_quotations_page();p:=public.module_export('loja_orcamentos','{}');
 if (p->>'count')::int<>(s->>'total')::int or jsonb_array_length(p->'rows')<=200 then raise exception 'store quotes export incomplete';end if;
 s:=public.store_agenda_page(1,'','quotation_contact','today');p:=public.module_export('loja_agenda','{"kind":"quotation_contact","period":"today"}');
 if (p->>'count')::int<>(s->>'count')::int then raise exception 'agenda export differs from filter';end if;
 p:=public.module_export('loja_pos-venda','{}');if (p->>'count')::int<>1 then raise exception 'aftersale purchase export duplicated events';end if;
 p:=public.module_export('loja_funil','{"from":"2026-01-01","until":"2026-12-31"}');if (p->>'count')::int<>10 then raise exception 'funnel populations absent';end if;
 begin perform public.module_export('loja_funil',jsonb_build_object('from','2026-01-01','until','2026-12-31','store',current_setting('qa.ag.other_store')));raise exception 'foreign funnel store filter ignored';exception when insufficient_privilege then null;end;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.other_admin'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin if (public.module_export('loja_orcamentos','{}')->>'count')::int<>0 or (public.module_export('loja_agenda','{}')->>'count')::int<>0 then raise exception 'foreign store export leaked';end if;end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.seller'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;s jsonb;begin
 p:=public.module_export('loja_orcamentos','{}');s:=public.store_quotations_page();
 if p->>'count'<>s->>'total' then raise exception 'seller author export differs from native list: % vs %',p->>'count',s->>'total';end if;
 p:=public.module_export('loja_interesses','{}');s:=public.store_interests_page();
 if p->>'count'<>s->>'total' then raise exception 'seller CRM export differs from native list: % vs %',p->>'count',s->>'total';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.cashier'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin begin perform public.module_export('loja_agenda','{}');raise exception 'cashier exported agenda';exception when insufficient_privilege then null;end;end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_fg_ids where key='coord'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;s jsonb;begin
 s:=public.field_goal_results('2026-06-01');p:=public.module_export('rua_metas','{"month":"2026-06-01"}');
 if (p->>'count')::int<>jsonb_array_length(s->'items') then raise exception 'goal export population differs';end if;
 if not exists(select 1 from jsonb_array_elements(p->'rows')r where r->>'seller_id'=(select id::text from qa_fg_ids where key='seller') and r->>'sales_cents'='20000') then raise exception 'field sale value export differs';end if;
 s:=public.field_commercial_page('2026-06-01');p:=public.module_export('rua_oportunidades','{"month":"2026-06-01"}');
 if (p->>'count')::int<>(s->>'count')::int then raise exception 'field opportunity export scope differs';end if;
end$$;
reset role;
select 'QA_MODULE_EXPORTS_INTEGRATION_PASS';
