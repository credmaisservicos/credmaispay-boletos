-- Advances start as awaiting_approval; the payout summary (store home, advances page) must count them too.
create or replace function public.payout_summary(p_store_id uuid default null::uuid)
returns table(status text, payout_count bigint, amount_cents bigint)
language plpgsql
stable security definer
set search_path to ''
as $function$
#variable_conflict use_column
declare
  v_scope uuid := private.summary_store_scope(p_store_id);
begin
  return query
  select labels.s, count(p.id), coalesce(sum(p.amount_cents), 0)::bigint
  from (values ('awaiting_approval'), ('pending'), ('processing'), ('completed'), ('failed')) as labels(s)
  left join public.store_payouts p on p.status = labels.s
    and ((v_scope is null and (select private.is_operator())) or p.store_id = v_scope)
  group by labels.s;
end;
$function$;
