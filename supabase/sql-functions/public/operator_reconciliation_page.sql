CREATE OR REPLACE FUNCTION public.operator_reconciliation_page(p_kind text DEFAULT NULL::text, p_page integer DEFAULT 1) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_result jsonb;
begin
 if auth.uid() is null or not coalesce((select private.is_operator()),false) then
  raise exception 'operator access required' using errcode='42501';
 end if;
 if p_page is null or p_page not between 1 and 1000000 or
  (p_kind is not null and p_kind not in('unknown_charge','duplicate_payment','payment_problem','payout_event','payout_stuck','asaas_operation_uncertain')) then
  raise exception 'invalid reconciliation filters' using errcode='22023';
 end if;
 with filtered as materialized (
  select x.*,st.name store_name from private.reconciliation_items() x
  left join public.stores st on st.id=x.store_id
  where p_kind is null or x.kind=p_kind
 ), totals as (
  select count(*) item_count from filtered
 ), bounds as (
  select item_count,least(p_page,greatest(1,ceil(item_count/100.0)::integer)) page from totals
 ), items as (
  select * from filtered order by happened_at desc nulls last,kind,ref
  limit 100 offset ((select page from bounds)-1)*100
 )
 select jsonb_build_object('count',b.item_count,'page',b.page,'page_size',100,
  'items',coalesce((select jsonb_agg(to_jsonb(i) order by i.happened_at desc nulls last,i.kind,i.ref) from items i),'[]'::jsonb))
 into v_result from bounds b;
 return v_result;
end $$;
