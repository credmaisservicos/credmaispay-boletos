CREATE OR REPLACE FUNCTION public.store_network_fee_pix_page(p_page integer DEFAULT 1) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_root uuid := (select private.network_root_id());
  v_enabled boolean := private.network_fee_pix_enabled(v_root);
  v_candidates jsonb := '[]'::jsonb;
  v_total integer := 0;
  v_total_cents bigint := 0;
  v_batches jsonb;
begin
  if v_root is null or not public.store_network_fee_pix_access() then
    raise exception 'grouped payments are not available' using errcode = '42501';
  end if;
  if p_page is null or p_page not between 1 and 100000 then
    raise exception 'invalid monthly fee page' using errcode = '22023';
  end if;

  if v_enabled then
    with eligible as materialized (
      select f.id, s.name as store_name, f.reference_month, f.due_on, f.amount_cents
      from public.store_fees f join private.network_units() u on u.store_id = f.store_id
      join public.stores s on s.id = f.store_id
      where f.kind = 'monthly' and f.status = 'open' and f.amount_cents > 0
        and f.charge_id is null and f.charge_requested_at is null and f.boleto_url is null and f.network_batch_id is null
        and not exists (
          select 1 from public.asaas_operations op where op.kind = 'charge'
            and op.target_reference = 'fee:' || f.id::text and op.state in ('creating','created','uncertain')
        )
    ), visible as (
      select * from eligible order by due_on,id offset ((p_page-1)*50) limit 50
    )
    select (select count(*) from eligible), (select coalesce(sum(amount_cents),0) from eligible),
      coalesce(jsonb_agg(to_jsonb(visible) order by due_on,id),'[]'::jsonb)
    into v_total,v_total_cents,v_candidates
    from visible;
  end if;
  select coalesce(jsonb_agg(private.store_fee_batch_summary(b.id) order by b.created_at desc,b.id),'[]'::jsonb)
    into v_batches from private.store_fee_batches b where b.root_store_id = v_root and b.state in ('reserved','issued');

  return jsonb_build_object('enabled',v_enabled,'fees',v_candidates,'fee_count',v_total,'fee_total_cents',v_total_cents::text,'batches',v_batches);
end;
$$;
