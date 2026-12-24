CREATE OR REPLACE FUNCTION public.mark_customer_contact_delivery(p_id uuid, p_accepted boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.customer_contact_changes set delivery = case when p_accepted is true then 'accepted' else 'unknown' end where id = p_id and status = 'active' and delivery = 'pending';
end; $$;
