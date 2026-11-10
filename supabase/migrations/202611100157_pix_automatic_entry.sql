-- Pix Automático entry (lot 5). The first payment of an authorization (its immediate QR) is a payment Asaas
-- generates by itself, without external reference. It carries the QR conciliation identifier (pixQrCodeId),
-- which is stored with the authorization; the webhook uses it to remember the payment as the sale's entry, and
-- the normal settlement (apply_bank_payment, target 'entry') pays it.
alter table public.pix_automatic_authorizations add column conciliation_identifier text unique
  check (conciliation_identifier is null or length(conciliation_identifier) <= 60);

create function public.attach_pix_automatic_entry_payment(p_conciliation text, p_charge_id text, p_amount_cents bigint)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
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
revoke all on function public.attach_pix_automatic_entry_payment(text, text, bigint) from public, anon, authenticated;
grant execute on function public.attach_pix_automatic_entry_payment(text, text, bigint) to service_role;
