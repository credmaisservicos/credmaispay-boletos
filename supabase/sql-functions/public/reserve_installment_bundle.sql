CREATE OR REPLACE FUNCTION public.reserve_installment_bundle(p_sale_id uuid, p_numbers integer[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_sale public.sales; v_claim uuid; v_quote jsonb; v_numbers integer[]; v_expires timestamptz;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select * into v_sale from public.sales where id=p_sale_id for update;
  if not found or v_sale.status<>'active' then return jsonb_build_object('unavailable',true); end if;
  delete from public.sale_payment_creations where sale_id=v_sale.id and expires_at<=now();
  if exists(select 1 from public.sale_payment_creations where sale_id=v_sale.id) then return jsonb_build_object('busy',true); end if;
  v_quote := private.bundle_quote(v_sale.id,p_numbers);
  if v_quote is null then return jsonb_build_object('unavailable',true); end if;
  select array_agg(value::integer order by ordinality) into v_numbers
  from jsonb_array_elements_text(v_quote->'numbers') with ordinality as numbers(value,ordinality);
  v_expires := nullif(v_quote->>'pix_expires_at','')::timestamptz;
  if v_quote->>'pix_copy_paste' is not null and v_expires>now()
    and cardinality(private.reserved_installment_boleto_ids(v_sale.id,v_numbers))=0 then
    return jsonb_build_object('copyPaste',v_quote->>'pix_copy_paste','expiresAt',v_expires,
      'amountCents',(v_quote->>'amount_cents')::bigint,'numbers',v_numbers);
  end if;
  insert into public.sale_payment_creations(sale_id,kind,bundle_numbers,expires_at)
  values(v_sale.id,'bundle',v_numbers,now()+interval '10 minutes') returning reservation_id into v_claim;
  return jsonb_build_object('reservation_id',v_claim,'amount_cents',(v_quote->>'amount_cents')::bigint,
    'previous_charge_id',v_quote->>'last_charge_id','numbers',v_numbers,
    'boleto_charge_ids',private.reserved_installment_boleto_ids(v_sale.id,v_numbers));
end;
$$;
