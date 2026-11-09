-- Integrator runs this inside BEGIN/ROLLBACK, after migrations137–140.
do $$begin
 if to_regprocedure('public.module_export(text,jsonb)') is null then raise exception 'Missing module export RPC';end if;
end$$;
select set_config('qa.export.admin',gen_random_uuid()::text,true);
select set_config('qa.export.analyst',gen_random_uuid()::text,true);
insert into auth.users(id,email) select current_setting('qa.export.'||v)::uuid,'qa-export-'||current_setting('qa.export.'||v)||'@example.invalid' from unnest(array['admin','analyst'])v;
insert into public.user_memberships(user_id,role,operator_role) select current_setting('qa.export.'||v)::uuid,'operator',v from unnest(array['admin','analyst'])v;
insert into public.operator_expenses(competence,category,description,amount_cents,status,created_by,updated_by)
 select '2099-11-01','tecnologia','CSV fixture '||n,101,'planned',current_setting('qa.export.admin')::uuid,current_setting('qa.export.admin')::uuid from generate_series(1,225)n;
insert into public.operator_expenses(competence,category,description,amount_cents,status,created_by,updated_by)
 select '2099-12-01','outros','CSV limit '||n,101,'planned',current_setting('qa.export.admin')::uuid,current_setting('qa.export.admin')::uuid from generate_series(1,5001)n;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.export.admin'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;begin
 p:=public.module_export('operador_custos','{"month":"2099-11-01","query":"CSV fixture","stage":"planned","category":"tecnologia"}');
 if (p->>'count')::int<>225 or jsonb_array_length(p->'rows')<>225 then raise exception 'export truncated at UI page size: %',p->>'count';end if;
 if p->'rows'->0->>'amount_cents'<>'101' then raise exception 'wrong export amount';end if;
 p:=public.module_export('operador_custos','{"month":"2099-11-01","stage":"paid"}');if (p->>'count')::int<>0 then raise exception 'export filters ignored';end if;
 begin perform public.module_export('operador_custos','{"month":"2099-12-01"}');raise exception 'oversize export silently truncated';exception when program_limit_exceeded then null;end;
 begin perform public.module_export('unknown','{}');raise exception 'unknown module accepted';exception when invalid_parameter_value then null;end;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.export.analyst'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
 begin perform public.module_export('operador_custos','{}');raise exception 'analyst exported finance';exception when insufficient_privilege then null;end;
 begin perform public.module_export('operador_prospeccao','{}');raise exception 'analyst exported prospects';exception when insufficient_privilege then null;end;
 begin perform public.module_export('loja_orcamentos','{}');raise exception 'operator exported store area';exception when insufficient_privilege then null;end;
end$$;
reset role;
do $$begin
 if has_function_privilege('anon','public.module_export(text,jsonb)','execute') then raise exception 'anonymous export granted';end if;
 if (select prosecdef from pg_proc where oid='public.module_export(text,jsonb)'::regprocedure) then raise exception 'export must preserve invoker RLS';end if;
end$$;
select 'QA_MODULE_EXPORTS_PASS';
