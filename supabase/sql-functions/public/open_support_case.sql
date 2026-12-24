CREATE OR REPLACE FUNCTION public.open_support_case(p_subject text, p_body text, p_category text, p_application_id uuid, p_store_id uuid, p_payout_id uuid, p_fee_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_operator boolean := (select private.is_operator());
  v_store uuid;
  v_id uuid;
begin
  if num_nonnulls(p_application_id, p_payout_id, p_fee_id) > 1 then
    raise exception 'choose one reference' using errcode = '22023';
  end if;
  v_store := case when v_operator then coalesce(p_store_id, (select store_id from public.applications where id = p_application_id))
    else (select private.current_store_id()) end;
  if v_store is not null then
    perform pg_advisory_xact_lock(hashtextextended('support-open:' || v_store::text, 0));
  end if;
  if p_payout_id is not null or p_fee_id is not null then
    if v_store is null or not (v_operator or ((p_payout_id is not null and (select private.store_can('repasses_ler'))) or (p_fee_id is not null and (select private.store_can('mensalidade_ler'))))) then
      raise exception 'finance scope required' using errcode = '42501';
    end if;
    if (p_payout_id is not null and not exists (select 1 from public.store_payouts where id = p_payout_id and store_id = v_store))
      or (p_fee_id is not null and not exists (select 1 from public.store_fees where id = p_fee_id and store_id = v_store)) then
      raise exception 'reference not found' using errcode = '42501';
    end if;
  end if;
  v_id := public.open_support_ticket(p_subject, p_body, p_application_id, p_store_id);
  update public.support_tickets
  set category = coalesce(p_category, 'outro'), payout_id = p_payout_id, fee_id = p_fee_id
  where id = v_id;
  return v_id;
end$$;
