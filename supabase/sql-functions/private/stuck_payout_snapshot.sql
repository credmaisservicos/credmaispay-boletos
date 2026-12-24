CREATE OR REPLACE FUNCTION private.stuck_payout_snapshot(p_payout_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'store_id',p.store_id,'batch_id',b.id,'amount_cents',coalesce(b.amount_cents,p.amount_cents),
    'started_at',coalesce(b.processing_started_at,p.processing_started_at),
    'provider_id',coalesce(b.provider_transfer_id,p.provider_transfer_id),
    'reference',(case when b.id is null then 'repasse-'||p.id else 'repasse-lote-'||b.id end)
      ||case when coalesce(b.key_generation,p.key_generation)>0 then '-r'||coalesce(b.key_generation,p.key_generation) else '' end)
  from public.store_payouts p left join public.store_payout_batches b on b.id=p.batch_id and b.store_id=p.store_id
  where p.id=p_payout_id and p.status='processing'
    and (p.batch_id is null or b.status='processing')
    and coalesce(b.processing_started_at,p.processing_started_at)<=now()-interval '1 hour';
$$;
