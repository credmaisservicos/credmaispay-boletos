CREATE OR REPLACE FUNCTION public.automatic_entry_charges_to_issue() RETURNS TABLE(sale_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select s.id from public.sales s
  where (select auth.role()) = 'service_role'
    and s.status = 'active' and s.entry_status = 'pending' and s.entry_cents > 0
    and s.entry_charge_id is null and s.entry_pix_copy_paste is null
    and (s.entry_issue_attempted_at is null or s.entry_issue_attempted_at < now() - interval '15 minutes')
    and not exists (select 1 from public.sale_payment_creations p where p.sale_id = s.id and p.expires_at > now())
    and private.needs_automatic_entry_charge(s.id)
  order by s.entry_issue_attempted_at asc nulls first, s.id
  limit 3;
$$;
