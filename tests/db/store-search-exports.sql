-- requires: store-modules.sql
-- Run after tests/db/store-modules.sql in the same enclosing BEGIN/ROLLBACK, with migration148 loaded.
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_a'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;e jsonb;q text;begin
 foreach q in array array['Synthetic customer A','Synthetic quotation',(select protocol from public.applications where id=current_setting('qa.sm.app')::uuid)] loop
  p:=public.store_aftersales_page(1,q);
  e:=public.module_export('loja_pos-venda',jsonb_build_object('query',q));
  if (p->>'total')::int<>1 or (e->>'count')::int<>1 or p->'items'<>e->'rows' then raise exception 'aftersale UI/export search parity failed: %',q;end if;
 end loop;
 p:=public.store_aftersales_page(2,'Synthetic customer A');
 if (p->>'total')::int<>1 or jsonb_array_length(p->'items')<>0 then raise exception 'pagination changed search count';end if;
 p:=public.store_aftersales_page(1,'no match','',null,null,current_setting('qa.sm.sale')::uuid);
 if (p->>'total')::int<>0 or p->'focused'->>'id'<>current_setting('qa.sm.sale') then raise exception 'focused sale lost across filters';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_b'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;begin
 p:=public.store_aftersales_page(1,'Synthetic customer A','',null,null,current_setting('qa.sm.sale')::uuid);
 if (p->>'total')::int<>0 or p->'focused'<>'null'::jsonb then raise exception 'foreign store sale leaked';end if;
 if (public.module_export('loja_pos-venda','{"query":"Synthetic customer A"}')->>'count')::int<>0 then raise exception 'foreign export leaked';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.cashier'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
 begin perform public.store_aftersales_page();raise exception 'cashier queried aftersales';exception when insufficient_privilege then null;end;
end$$;
reset role;
do $$begin
 if has_function_privilege('anon','public.store_aftersales_page(integer,text,text,date,date,uuid,integer)','execute') then raise exception 'anonymous aftersales access granted';end if;
 if (select prosecdef from pg_proc where oid='public.store_aftersales_page(integer,text,text,date,date,uuid,integer)'::regprocedure) then raise exception 'aftersale RPC bypasses RLS';end if;
end$$;
select 'QA_STORE_SEARCH_EXPORTS_PASS';
