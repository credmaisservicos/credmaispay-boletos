CREATE OR REPLACE FUNCTION private.create_sale_advance(p_sale_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v public.sales;
  v_accepted_at timestamptz;
begin
  select * into v from public.sales where id = p_sale_id for update;
  if not found or v.payout_model <> 'advance' or v.status not in ('active', 'paid') then return; end if;
  if coalesce(v.entry_cents, 0) > 0 and v.entry_status is distinct from 'paid' then return; end if;
  select coalesce(c.accepted_at,now()) into v_accepted_at from public.sale_contracts c
  where c.sale_id=v.id and c.status='accepted';
  if not found then return; end if;
  if v.sale_amount_cents - v.commission_cents <= 0 then return; end if;
  insert into public.store_payouts (store_id, sale_id, source, amount_cents, gross_cents, commission_cents, status, eligible_at)
  values (v.store_id, v.id, 'advance', v.sale_amount_cents - v.commission_cents, v.sale_amount_cents, v.commission_cents, 'awaiting_approval', greatest(v_accepted_at + interval '24 hours', now()))
  on conflict do nothing;
  if found then
    insert into public.audit_events (store_id, application_id, event_type, details)
    values (v.store_id, v.application_id, 'payout.advance_created',
      jsonb_build_object('sale_id', v.id, 'amount_cents', v.sale_amount_cents - v.commission_cents, 'commission_cents', v.commission_cents));
  end if;
end $$;
