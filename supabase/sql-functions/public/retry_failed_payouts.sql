CREATE OR REPLACE FUNCTION public.retry_failed_payouts() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_id uuid; v_count integer := 0;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  for v_id in select id from public.store_payouts where status = 'failed' order by created_at limit 200 loop
    perform public.retry_store_payout(v_id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end; $$;
