-- requires: payout-search-paging.sql
-- 205 advances waiting (200 older ones on a store without payout account): item 201+ must stay reachable by page.
-- Isolate this queue from any advances created by the dependency's exact synthetic sale IDs.
delete from public.store_payouts p
using qa_payout_keys k
where p.sale_id = k.sale_id and p.source = 'advance';

insert into public.store_payouts(store_id,sale_id,source,amount_cents,gross_cents,commission_cents,status,created_at)
select s.store_id,s.id,'advance',9500,10000,500,'awaiting_approval','2026-11-01T12:00:00Z'::timestamptz+k.n*interval '1 minute'
from qa_payout_keys k join public.sales s on s.id=k.sale_id where k.n<=204 or k.n=1206;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_payout_users where kind='operator'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;q jsonb;last jsonb;begin
 p:=public.operator_advance_queue(1,6);
 if (p->>'count')::int<>205 or (p->>'amount_cents')::bigint<>205*9500 or (p->>'gross_cents')::bigint<>205*10000 or (p->>'commission_cents')::bigint<>205*500 then raise exception 'advance totals are not real: %',p; end if;
 if jsonb_array_length(p->'rows')<>6 or p->'rows'->0->>'application_id' is null or not (p->'rows'->0 ? 'store_name') then raise exception 'advance rows/metadata missing'; end if;
 q:=public.operator_advance_queue(34,6);
 if jsonb_array_length(q->'rows')<>6 or q->'rows'->0->>'id' = p->'rows'->0->>'id' then raise exception 'page 34 wrong'; end if;
 last:=public.operator_advance_queue(1000000,6);
 if (last->>'page')::int<>35 or jsonb_array_length(last->'rows')<>1 or (last->'rows'->0->>'store_id')::uuid<>current_setting('qa.payout.store_b')::uuid then raise exception 'advance 205 unreachable: %',last; end if;
 if (select count(distinct r->>'id') from generate_series(1,35) g, jsonb_array_elements(public.operator_advance_queue(g,6)->'rows') r)<>205 then raise exception 'pages overlap or skip advances'; end if;
 if p<>public.operator_advance_queue(1,6) then raise exception 'advance order not deterministic'; end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_payout_users where kind='admin_a'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin begin perform public.operator_advance_queue();raise exception 'store user read advance queue';exception when insufficient_privilege then null;end;end$$;
reset role;
do $$begin if has_function_privilege('anon','public.operator_advance_queue(integer,integer)','execute') then raise exception 'anonymous advance queue'; end if; end$$;
select 'QA_ADVANCE_QUEUE_PASS';
