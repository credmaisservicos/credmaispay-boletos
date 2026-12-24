CREATE OR REPLACE FUNCTION public.attach_pix_automatic_entry_authorization(p_sale_id uuid, p_reservation_id uuid, p_environment text, p_remote_id text, p_frequency text, p_value_cents bigint, p_customer_id text, p_copy_paste text, p_expires_at timestamp with time zone, p_conciliation_identifier text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_sale public.sales; v_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select * into v_sale from public.sales where id=p_sale_id for update;
  if not found or v_sale.status<>'active' or v_sale.entry_status<>'pending' or v_sale.entry_cents<=0 then
    raise exception 'entry is not payable' using errcode='22023';
  end if;
  if not exists(select 1 from public.sale_payment_creations where sale_id=p_sale_id and reservation_id=p_reservation_id
    and kind='entry' and expires_at>now()) then raise exception 'entry reservation expired' using errcode='22023'; end if;
  if exists(select 1 from public.pix_automatic_authorizations where sale_id=p_sale_id and status in ('created','active')) then
    raise exception 'previous authorization is still active' using errcode='22023';
  end if;
  if p_environment not in ('sandbox','production') or p_remote_id is null or length(p_remote_id) not between 1 and 120
    or p_frequency not in ('WEEKLY','MONTHLY') or p_value_cents is null or p_value_cents<=0
    or p_customer_id is null or length(p_customer_id) not between 1 and 120
    or p_copy_paste is null or length(p_copy_paste) not between 1 and 1000
    or p_expires_at is null or p_expires_at<=now() or p_expires_at>now()+interval '4 days'
    or p_conciliation_identifier is null or length(p_conciliation_identifier) not between 1 and 120 then
    raise exception 'invalid authorization details' using errcode='22023';
  end if;
  insert into public.pix_automatic_authorizations(sale_id,store_id,environment,remote_id,frequency,value_cents,
    customer_id,copy_paste,expires_at,conciliation_identifier)
  values(v_sale.id,v_sale.store_id,p_environment,p_remote_id,p_frequency,p_value_cents,p_customer_id,p_copy_paste,p_expires_at,p_conciliation_identifier)
  returning id into v_id;
  delete from public.sale_payment_creations where sale_id=p_sale_id and reservation_id=p_reservation_id;
  return v_id;
end;
$$;
