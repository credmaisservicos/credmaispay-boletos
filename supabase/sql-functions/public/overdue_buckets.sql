CREATE OR REPLACE FUNCTION public.overdue_buckets(p_mins integer[], p_maxs integer[]) RETURNS TABLE(bucket integer, item_count bigint, amount_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if coalesce(array_length(p_mins, 1), 0) <> coalesce(array_length(p_maxs, 1), 0) or coalesce(array_length(p_mins, 1), 0) > 20 then
    raise exception 'invalid buckets' using errcode = '22023';
  end if;
  return query
  select b.ord::integer, count(x.id)::bigint, coalesce(sum(x.amount_cents), 0)::bigint
  from unnest(p_mins, p_maxs) with ordinality as b(min_days, max_days, ord)
  left join public.installments x on x.due_on < v_today and x.status not in ('paid', 'cancelled') and x.written_off_at is null
    and v_today - private.collection_effective_due_on(x.due_on) between b.min_days and b.max_days
  group by b.ord order by b.ord;
end;
$$;
