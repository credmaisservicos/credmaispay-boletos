CREATE OR REPLACE FUNCTION public.finish_payment_receipt(p_receipt_id uuid, p_success boolean, p_error_code text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.payment_receipts set status = case when p_success then 'sent' else 'failed' end, sent_at = case when p_success then now() end, last_error_code = left(p_error_code, 100)
  where id = p_receipt_id;
end; $$;
