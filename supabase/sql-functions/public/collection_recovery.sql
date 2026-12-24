CREATE OR REPLACE FUNCTION public.collection_recovery(p_days integer) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 7), 365));
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return (select jsonb_build_object(
    'contacted_sales', count(distinct cc.sale_id),
    'recovered_sales', count(distinct cc.sale_id) filter (where exists (select 1 from public.installments i where i.sale_id = cc.sale_id and i.status = 'paid' and i.paid_at between cc.created_at and cc.created_at + interval '7 days')),
    'recovered_cents', coalesce((select sum(coalesce(i.paid_amount_cents, i.amount_cents)) from public.installments i where i.status = 'paid'
      and exists (select 1 from public.collection_contacts c2 where c2.sale_id = i.sale_id and c2.created_at >= v_since and i.paid_at between c2.created_at and c2.created_at + interval '7 days')), 0),
    'by_channel', coalesce((select jsonb_object_agg(channel, n) from (select channel, count(*) as n from public.collection_contacts where created_at >= v_since group by channel) x), '{}'::jsonb))
    from public.collection_contacts cc where cc.created_at >= v_since);
end; $$;
