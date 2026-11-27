create index collection_contacts_productivity_created_idx on public.collection_contacts(created_at) where created_by is not null;
create index collection_contacts_linked_promise_idx on public.collection_contacts(installment_id,created_at desc,id desc)
  where outcome='promised' and installment_id is not null and promise_status<>'cancelled';

create function public.operator_collection_productivity(p_from date,p_to date)
returns table (user_id uuid,display_name text,active boolean,contacts bigint,promises bigint,recovered_installments bigint,recovered_cents bigint)
language plpgsql stable security definer set search_path='' as $$
declare v_from timestamptz; v_until timestamptz;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_to<p_from or p_to-p_from>=90
    or p_to>(now() at time zone 'America/Sao_Paulo')::date then raise exception 'invalid reporting period' using errcode='22023'; end if;
  v_from:=p_from::timestamp at time zone 'America/Sao_Paulo';
  v_until:=least((p_to+1)::timestamp at time zone 'America/Sao_Paulo',now());
  return query with contact_counts as (
    select c.created_by,count(*) as contacts,count(*) filter (where c.outcome='promised') as promises
    from public.collection_contacts c where c.created_by is not null and c.created_at>=v_from and c.created_at<v_until group by c.created_by
  ), receipts as (
    -- One confirmed receipt per installment, attributed to the last uncancelled promise linked to that exact installment.
    -- Resolve the last promise before checking its author so an unknown author cannot shift credit to an earlier one.
    select promise.created_by,count(*) as recovered_installments,sum(i.paid_amount_cents)::bigint as recovered_cents
    from public.installments i join public.sales s on s.id=i.sale_id and s.store_id=i.store_id and s.status in ('active','paid')
    cross join lateral (
      select c.created_by from public.collection_contacts c
      where c.installment_id=i.id and c.sale_id=i.sale_id and c.store_id=i.store_id and c.outcome='promised'
        and c.promise_status<>'cancelled' and c.created_at>=i.paid_at-interval '7 days' and c.created_at<i.paid_at
      order by c.created_at desc,c.id desc limit 1
    ) promise
    where i.status='paid' and i.paid_amount_cents>0 and i.agreement_id is null
      and i.paid_at>=v_from and i.paid_at<v_until and i.due_on<(i.paid_at at time zone 'America/Sao_Paulo')::date
    group by promise.created_by
  )
  select m.user_id,coalesce(nullif(trim(m.display_name),''),u.email,'Operador'),m.active,
    coalesce(c.contacts,0),coalesce(c.promises,0),coalesce(r.recovered_installments,0),coalesce(r.recovered_cents,0)
  from public.user_memberships m join auth.users u on u.id=m.user_id
  left join contact_counts c on c.created_by=m.user_id left join receipts r on r.created_by=m.user_id
  where m.role='operator' and (c.created_by is not null or r.created_by is not null)
  order by coalesce(r.recovered_cents,0) desc,coalesce(c.contacts,0) desc,m.user_id;
end $$;
revoke all on function public.operator_collection_productivity(date,date) from public,anon,authenticated,service_role;
grant execute on function public.operator_collection_productivity(date,date) to authenticated;

notify pgrst,'reload schema';
