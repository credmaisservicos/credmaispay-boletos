CREATE OR REPLACE FUNCTION private.store_payout_receipts(p_store uuid, p_ids uuid[]) RETURNS TABLE(payout_id uuid, amount_cents bigint, confirmed_at timestamp with time zone, store_name text, protocol text, transfer_id text, environment text, pix_end_to_end_id text, batch_amount_cents bigint)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $_$
  select p.id,p.amount_cents,p.completed_at,s.name,a.protocol,o.remote_id,o.environment,o.pix_end_to_end_id,b.amount_cents
  from public.store_payouts p
  join public.stores s on s.id=p.store_id
  join public.sales v on v.id=p.sale_id and v.store_id=p.store_id
  join public.applications a on a.id=v.application_id and a.store_id=p.store_id
  left join public.store_payout_batches b on b.id=p.batch_id and b.store_id=p.store_id and b.status='completed' and b.completed_at is not null
  join public.asaas_operations o on o.store_id=p.store_id and o.kind='transfer' and o.state='created'
    and o.remote_id ~ '^[A-Za-z0-9_-]{1,120}$'
    and 'asaas:'||o.environment||':'||o.remote_id=case when p.batch_id is null then p.provider_transfer_id else b.provider_transfer_id end
    and o.amount_cents=coalesce(b.amount_cents,p.amount_cents)
    and o.target_reference=case when p.batch_id is null then 'repasse-'||p.id else 'repasse-lote-'||b.id end
      ||case when coalesce(b.key_generation,p.key_generation)>0 then '-r'||coalesce(b.key_generation,p.key_generation) else '' end
  where p.store_id=p_store and p.id=any(p_ids) and p.status='completed' and p.completed_at is not null
    and (p.batch_id is null or (b.id is not null and b.amount_cents>=p.amount_cents));
$_$;
