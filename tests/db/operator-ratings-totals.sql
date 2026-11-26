-- requires: store-modules.sql
insert into public.customer_ratings(cpf, sale_id, store_id, store_stars, service_stars, comment)
select lpad(n::text, 11, '0'), current_setting('qa.sm.sale')::uuid, current_setting('qa.sm.store_a')::uuid,
  case when n = 301 then 1 else 5 end, 4, case when n <= 300 then 'Synthetic rating' end
from generate_series(1, 301) n;

insert into public.customer_requests(cpf, customer_name, kind, message, status, feedback)
select '19000000001', 'Synthetic customer', 'duvida', 'Synthetic request', 'answered', 3
from generate_series(1, 1001);

set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', current_setting('qa.sm.operator'), 'aal', 'aal2')::text, true);
do $$
declare
  v_store uuid := current_setting('qa.sm.store_a')::uuid;
  v_total bigint;
  v_low bigint;
  v_feedback bigint;
begin
  select sum(total) filter (where group_name = 'store'),
    max(total) filter (where group_name = 'low'),
    max(total) filter (where group_name = 'support' and stars = 3)
  into v_total, v_low, v_feedback from public.operator_ratings_totals(v_store, 4::smallint, false);
  if v_total is distinct from 301 or v_low is distinct from 1 or coalesce(v_feedback, 0) < 1001 then
    raise exception 'truncated or invalid ratings totals: %, %, %', v_total, v_low, v_feedback;
  end if;

  select sum(total) into v_total from public.operator_ratings_totals(v_store, null, true) where group_name = 'store';
  if v_total is distinct from 300 then raise exception 'comment filter ignored: %', v_total; end if;
  if exists (select 1 from public.operator_ratings_totals(current_setting('qa.sm.store_b')::uuid, null, false) where group_name = 'store') then
    raise exception 'store filter ignored';
  end if;
end $$;

select set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', current_setting('qa.sm.user_a'), 'aal', 'aal2')::text, true);
do $$ begin
  begin
    perform public.operator_ratings_totals(null, null, false);
    raise exception 'store accessed operator ratings totals';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
