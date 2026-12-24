CREATE OR REPLACE FUNCTION private.block_reject_during_sale_cancellation() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if old.status = 'pending' and new.status = 'rejected'
     and exists (select 1 from public.sales s where s.id = old.sale_id and s.cancellation_pending_at > now() - interval '10 minutes') then
    raise exception 'sale cancellation in progress' using errcode = '55P03';
  end if;
  return new;
end;
$$;
