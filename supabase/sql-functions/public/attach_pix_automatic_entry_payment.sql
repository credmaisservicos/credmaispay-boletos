CREATE OR REPLACE FUNCTION public.attach_pix_automatic_entry_payment(p_conciliation text, p_charge_id text, p_amount_cents bigint) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_auth public.pix_automatic_authorizations; v_sale public.sales;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_auth from public.pix_automatic_authorizations where conciliation_identifier = p_conciliation;
  if not found then return null; end if;
  select * into v_sale from public.sales where id = v_auth.sale_id for update;
  if not found or v_sale.entry_cents <> p_amount_cents then raise exception 'pix automatic entry mismatch' using errcode = '22023'; end if;
  perform private.remember_bank_charge(p_charge_id, 'entry', v_sale.id, v_sale.store_id, p_amount_cents, now() + interval '3 days');
  return v_sale.id;
end; $$;
