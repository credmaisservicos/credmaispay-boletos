-- A payment link can show the recorded payment for its own sale while the link is valid.
create function public.pay_link_receipts(p_token text, p_item_id uuid default null, p_kind text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_sale uuid;
  v_receipts jsonb;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$'
    or (p_item_id is null) <> (p_kind is null)
    or (p_kind is not null and p_kind not in ('parcela', 'acordo')) then return null; end if;

  v_sale := private.payment_link_sale(p_token);
  if v_sale is null then
    if exists(select 1 from public.payment_links l
      where l.token_hash = encode(extensions.digest(p_token,'sha256'),'hex') and l.expires_at <= now()) then
      return '{"status":"expired"}'::jsonb;
    end if;
    return null;
  end if;

  with receipts as (
    select i.id as item_id, 'parcela'::text as kind, i.installment_number as number,
      false as is_entry, i.paid_amount_cents, i.paid_at
    from public.sales s join public.installments i on i.sale_id = s.id and i.store_id = s.store_id
    where s.id = v_sale and i.status = 'paid' and i.paid_amount_cents > 0 and i.paid_at <= now()
      and (p_item_id is null or (p_kind = 'parcela' and i.id = p_item_id))
    union all
    select i.id, 'acordo', i.number, i.is_entry, i.paid_amount_cents, i.paid_at
    from public.sales s
    join public.agreements a on a.sale_id = s.id and a.store_id = s.store_id
    join public.agreement_installments i on i.agreement_id = a.id and i.store_id = a.store_id
    where s.id = v_sale and i.status = 'paid' and i.paid_amount_cents > 0 and i.paid_at <= now()
      and (p_item_id is null or (p_kind = 'acordo' and i.id = p_item_id))
  )
  select coalesce(jsonb_agg(to_jsonb(r) order by r.paid_at desc,r.kind,r.number,r.item_id),'[]'::jsonb)
    into v_receipts from receipts r;
  return jsonb_build_object('status','ok','receipts',v_receipts);
end;
$$;
revoke all on function public.pay_link_receipts(text,uuid,text) from public;
grant execute on function public.pay_link_receipts(text,uuid,text) to anon, authenticated;
notify pgrst, 'reload schema';
