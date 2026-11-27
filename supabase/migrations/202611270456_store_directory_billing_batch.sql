-- Keep the per-store check and the network directory on the same billing rule.
create view private.store_setup_blocks with (security_invoker=true) as
select distinct f.store_id
from public.store_fees f
cross join public.platform_settings s
where s.singleton and f.kind='setup' and f.status='open'
  and greatest(f.due_on,(f.created_at at time zone 'America/Sao_Paulo')::date)+s.setup_block_days
    < (now() at time zone 'America/Sao_Paulo')::date
  and not exists (
    select 1 from public.store_controls c
    where c.store_id=f.store_id and c.unblocked_until>=(now() at time zone 'America/Sao_Paulo')::date
  );
revoke all on private.store_setup_blocks from public,anon,authenticated,service_role;

create or replace function private.store_is_blocked(p_store_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.store_setup_blocks b where b.store_id=p_store_id);
$$;

create function private.operator_blocked_store_ids()
returns table(store_id uuid) language plpgsql stable security definer set search_path='' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;
  return query select b.store_id from private.store_setup_blocks b;
end;
$$;
revoke all on function private.operator_blocked_store_ids() from public,anon,authenticated,service_role;
grant execute on function private.operator_blocked_store_ids() to authenticated;

create or replace function public.operator_store_directory_snapshot(p_since date)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  v_since timestamptz:=p_since::timestamp at time zone 'America/Sao_Paulo';
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;

  return (
    with sold as (
      select s.store_id,sum(s.sale_amount_cents)::bigint as cents from public.sales s
      where s.created_at>=v_since group by s.store_id
    ), balances as (
      select i.store_id,sum(i.amount_cents)::bigint as open_cents,
        (sum(i.amount_cents) filter(where i.due_on<v_today))::bigint as overdue_cents
      from public.installments i where i.status not in ('paid','cancelled') group by i.store_id
    ), applications as (
      select a.store_id,count(*) as n from public.applications a
      where a.status in ('submitted','in_review','needs_information') group by a.store_id
    ), metrics as (
      select st.id as store_id,coalesce(sold.cents,0) as sold_cents,coalesce(balances.open_cents,0) as open_cents,
        coalesce(balances.overdue_cents,0) as overdue_cents,coalesce(applications.n,0) as open_count,
        (st.active and bill.store_id is not null) as blocked
      from public.stores st
      left join sold on sold.store_id=st.id
      left join balances on balances.store_id=st.id
      left join applications on applications.store_id=st.id
      left join private.operator_blocked_store_ids() bill on bill.store_id=st.id
    )
    select coalesce(jsonb_agg(to_jsonb(m) order by m.store_id),'[]'::jsonb) from metrics m
  );
end;
$$;

notify pgrst,'reload schema';
