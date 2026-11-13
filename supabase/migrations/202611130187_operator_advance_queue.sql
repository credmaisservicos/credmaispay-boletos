-- Advances waiting for finance: one page (oldest first, id as tie-break) plus the real totals, so no advance is
-- left outside a fixed read ceiling. Invoker function: native RLS and the operator check stay in force.
create function public.operator_advance_queue(p_page integer default 1, p_size integer default 6)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_size integer := least(greatest(coalesce(p_size, 6), 1), 50);
  v_page integer;
  v_result jsonb;
begin
  if auth.uid() is null or not coalesce(private.is_operator(), false) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_page is null or p_page not between 1 and 1000000 then raise exception 'invalid page' using errcode = '22023'; end if;
  select least(p_page, greatest(1, ((count(*) + v_size - 1) / v_size)::integer)) into v_page
    from public.store_payouts where source = 'advance' and status = 'awaiting_approval';
  select jsonb_build_object(
    'page', v_page,
    'count', count(*),
    'amount_cents', coalesce(sum(p.amount_cents), 0),
    'gross_cents', coalesce(sum(p.gross_cents), 0),
    'commission_cents', coalesce(sum(p.commission_cents), 0),
    'oldest_at', min(p.created_at),
    'rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at, r.id) from (
      select q.id, q.store_id, q.sale_id, q.amount_cents, q.gross_cents, q.commission_cents, q.created_at,
        st.name store_name, st.payout_method, s.application_id
      from public.store_payouts q
      left join public.stores st on st.id = q.store_id
      left join public.sales s on s.id = q.sale_id and s.store_id = q.store_id
      where q.source = 'advance' and q.status = 'awaiting_approval'
      order by q.created_at, q.id limit v_size offset (v_page - 1) * v_size) r), '[]'::jsonb))
  into v_result from public.store_payouts p where p.source = 'advance' and p.status = 'awaiting_approval';
  return v_result;
end $$;
revoke all on function public.operator_advance_queue(integer, integer) from public, anon;
grant execute on function public.operator_advance_queue(integer, integer) to authenticated;
notify pgrst, 'reload schema';
