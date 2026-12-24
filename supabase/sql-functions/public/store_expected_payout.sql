CREATE OR REPLACE FUNCTION public.store_expected_payout(p_store_id uuid DEFAULT NULL::uuid) RETURNS TABLE(expected_cents bigint, open_installments bigint, next_due_on date)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_store uuid := coalesce(p_store_id, (select private.current_store_id()));
begin
  if not (select private.is_operator()) and not (select private.store_can('repasses_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if not (select private.is_operator()) and v_store is distinct from (select private.current_store_id()) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  return query
  with open_items as (
    select i.sale_id, i.due_on, r.before_cents, r.upto_cents, s.entry_cents
    from public.installments i
    join public.sales s on s.id = i.sale_id
    cross join lateral private.installment_principal_range(i.id) r
    where i.store_id = v_store and s.status = 'active' and i.status not in ('paid', 'cancelled')
  ), installment_share as (
    select coalesce(sum(private.net_payout_cents(o.sale_id, o.entry_cents + o.before_cents, o.entry_cents + o.upto_cents)), 0) as cents,
      count(*) as items, min(o.due_on) as next_due
    from open_items o
  ), entry_share as (
    select coalesce(sum(private.net_payout_cents(s.id, 0, s.entry_cents)), 0) as cents
    from public.sales s
    where s.store_id = v_store and s.status = 'active' and s.entry_status = 'pending' and s.entry_cents > 0
  ), agreement_share as (
    select coalesce(sum(a.store_share_cents - coalesce((
      select sum(p.amount_cents) from public.store_payouts p
      join public.agreement_installments ai on ai.id = p.agreement_installment_id
      where ai.agreement_id = a.id), 0)), 0) as cents,
      (select count(*) from public.agreement_installments ai join public.agreements a2 on a2.id = ai.agreement_id
        where a2.store_id = v_store and a2.status = 'active' and ai.status = 'open') as items,
      (select min(ai.due_on) from public.agreement_installments ai join public.agreements a2 on a2.id = ai.agreement_id
        where a2.store_id = v_store and a2.status = 'active' and ai.status = 'open') as next_due
    from public.agreements a
    where a.store_id = v_store and a.status = 'active'
  )
  select (i.cents + e.cents + ag.cents)::bigint, (i.items + ag.items)::bigint, least(i.next_due, ag.next_due)
  from installment_share i cross join entry_share e cross join agreement_share ag;
end;
$$;
