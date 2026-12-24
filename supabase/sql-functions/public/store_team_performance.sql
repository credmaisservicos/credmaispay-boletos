CREATE OR REPLACE FUNCTION public.store_team_performance(p_from date, p_to date) RETURNS TABLE(user_id uuid, email text, role text, applications bigint, approved bigint, rejected bigint, sales bigint, sales_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null or not (select private.is_store_admin()) then raise exception 'store admin required' using errcode='42501'; end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_to<p_from then
    raise exception 'invalid reporting period' using errcode='22023';
  end if;
  return query
  with bounds as (
    select p_from::timestamp at time zone 'America/Sao_Paulo' as starts_at,
      (p_to+1)::timestamp at time zone 'America/Sao_Paulo' as ends_at
  ), requests as (
    select a.created_by as author,count(*) as submitted,
      count(*) filter(where a.status in ('approved','sale_completed','expired')) as approved_count,
      count(*) filter(where a.status='rejected') as rejected_count
    from public.applications a cross join bounds b
    where a.store_id=v_store and a.status<>'draft' and a.submitted_at>=b.starts_at and a.submitted_at<b.ends_at
    group by a.created_by
  ), completed as (
    select a.created_by as author,count(*) as sales_count,sum(s.sale_amount_cents)::bigint as amount
    from public.sales s join public.applications a on a.id=s.application_id and a.store_id=s.store_id cross join bounds b
    where s.store_id=v_store and s.status<>'cancelled' and s.created_at>=b.starts_at and s.created_at<b.ends_at
    group by a.created_by
  )
  select t.user_id,t.name,t.role,coalesce(r.submitted,0),coalesce(r.approved_count,0),coalesce(r.rejected_count,0),
    coalesce(c.sales_count,0),coalesce(c.amount,0)
  from private.store_reporting_team(v_store) t
  left join requests r on r.author=t.user_id left join completed c on c.author=t.user_id;
end;
$$;
