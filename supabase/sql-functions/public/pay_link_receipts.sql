CREATE OR REPLACE FUNCTION public.pay_link_receipts(p_token text, p_item_id uuid DEFAULT NULL::uuid, p_kind text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_sale uuid;
  v_receipts jsonb;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$'
    or (p_item_id is null) <> (p_kind is null)
    or (p_kind is not null and p_kind not in ('parcela', 'acordo','lote')) then return null; end if;

  v_sale := private.payment_link_sale(p_token);
  if v_sale is null then
    -- Settled sales retain read-only receipts for the original link lifetime.
    select s.id into v_sale
    from public.payment_links l join public.sales s on s.id=l.sale_id and s.store_id=l.store_id
    where l.token_hash=encode(extensions.digest(p_token,'sha256'),'hex')
      and l.expires_at>now() and s.status='paid' and private.sale_contract_payment_allowed(s.id);
  end if;
  if v_sale is null then
    if exists(select 1 from public.payment_links l
      where l.token_hash = encode(extensions.digest(p_token,'sha256'),'hex') and l.expires_at <= now()) then
      return '{"status":"expired"}'::jsonb;
    end if;
    return null;
  end if;

  with receipts as (
    select i.id as item_id, 'parcela'::text as kind, i.installment_number as number,
      false as is_entry, i.paid_amount_cents, i.paid_at, null::jsonb as items
    from public.sales s join public.installments i on i.sale_id = s.id and i.store_id = s.store_id
    where s.id = v_sale and i.status = 'paid' and i.paid_amount_cents > 0 and (i.paid_at <= now() or (i.paid_method='manual'
        and (i.paid_at at time zone 'America/Sao_Paulo')::date=(now() at time zone 'America/Sao_Paulo')::date))
      and (p_item_id is null or (p_kind = 'parcela' and i.id = p_item_id))
    union all
    select i.id, 'acordo', i.number, i.is_entry, i.paid_amount_cents, i.paid_at,null::jsonb
    from public.sales s
    join public.agreements a on a.sale_id = s.id and a.store_id = s.store_id
    join public.agreement_installments i on i.agreement_id = a.id and i.store_id = a.store_id
    where s.id = v_sale and i.status = 'paid' and i.paid_amount_cents > 0 and (i.paid_at <= now() or (i.paid_method='manual'
        and (i.paid_at at time zone 'America/Sao_Paulo')::date=(now() at time zone 'America/Sao_Paulo')::date))
      and (p_item_id is null or (p_kind = 'acordo' and i.id = p_item_id))
    union all
    select b.id,'lote',0,false,b.paid_amount_cents,b.paid_at,
      (select jsonb_agg(jsonb_build_object('number',(x->>'installment_number')::integer,
        'amount_cents',(x->>'pay_cents')::bigint) order by (x->>'installment_number')::integer)
        from jsonb_array_elements(b.items) x)
    from public.sales s join public.installment_bundles b on b.sale_id=s.id and b.store_id=s.store_id
    where s.id=v_sale and b.status='paid' and b.paid_amount_cents>0 and b.paid_at<=now()
      and (p_item_id is null or (p_kind='lote' and b.id=p_item_id))
  )
  select coalesce(jsonb_agg(case when r.items is null then to_jsonb(r)-'items' else to_jsonb(r) end order by r.paid_at desc,r.kind,r.number,r.item_id),'[]'::jsonb)
    into v_receipts from receipts r;
  return jsonb_build_object('status','ok','receipts',v_receipts);
end;
$_$;
