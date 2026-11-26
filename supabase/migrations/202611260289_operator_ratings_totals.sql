create function public.operator_ratings_totals(p_store_id uuid, p_score smallint, p_comments boolean)
returns table (group_name text, stars smallint, total bigint)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;

  return query
  with purchase_scores as (
    select r.store_stars, r.service_stars, count(*) as n
    from public.customer_ratings r
    where (p_store_id is null or r.store_id = p_store_id)
      and (p_score is null or p_score in (r.store_stars, r.service_stars))
      and (not p_comments or r.comment <> '')
    group by r.store_stars, r.service_stars
  )
  select 'store'::text, p.store_stars, sum(p.n)::bigint from purchase_scores p group by p.store_stars
  union all
  select 'service', p.service_stars, sum(p.n)::bigint from purchase_scores p group by p.service_stars
  union all
  select 'low', 0::smallint, coalesce(sum(p.n), 0)::bigint from purchase_scores p where least(p.store_stars, p.service_stars) <= 2
  union all
  select 'support', r.feedback, count(*) from public.customer_requests r where r.feedback is not null group by r.feedback;
end
$$;

revoke all on function public.operator_ratings_totals(uuid, smallint, boolean) from public, anon, authenticated;
grant execute on function public.operator_ratings_totals(uuid, smallint, boolean) to authenticated;
