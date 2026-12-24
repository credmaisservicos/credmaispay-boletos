CREATE OR REPLACE FUNCTION public.billing_summary(p_store_id uuid DEFAULT NULL::uuid) RETURNS TABLE(bucket text, installment_count bigint, amount_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_scope uuid := private.summary_store_scope(p_store_id);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) and not (select private.store_can('financeiro_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  return query
  with scoped as (
    select i.status, case when i.status not in ('paid', 'cancelled') then private.collection_effective_due_on(i.due_on) end as due_on, i.amount_cents, i.boleto_url
    from public.installments i
    where (v_scope is null and (select private.is_operator())) or i.store_id = v_scope
  ), buckets as (
    select 'open'::text as b, s.amount_cents from scoped s where s.status not in ('paid', 'cancelled')
    union all select 'overdue', s.amount_cents from scoped s where s.status not in ('paid', 'cancelled') and s.due_on < v_today
    union all select 'week', s.amount_cents from scoped s where s.status not in ('paid', 'cancelled') and s.due_on between v_today and v_today + 7
    union all select 'no_boleto', s.amount_cents from scoped s where s.status = 'scheduled' and s.boleto_url is null
    union all select 'paid', s.amount_cents from scoped s where s.status = 'paid'
    union all select 'all', s.amount_cents from scoped s
  )
  select labels.b, count(buckets.amount_cents), coalesce(sum(buckets.amount_cents), 0)::bigint
  from (values ('open'), ('overdue'), ('week'), ('no_boleto'), ('paid'), ('all')) as labels(b)
  left join buckets on buckets.b = labels.b
  group by labels.b;
end;
$$;
