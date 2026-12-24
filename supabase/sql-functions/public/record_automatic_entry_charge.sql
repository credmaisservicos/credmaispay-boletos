CREATE OR REPLACE FUNCTION public.record_automatic_entry_charge(p_sale_id uuid, p_outcome text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_outcome is null or p_outcome not in ('created', 'failed', 'uncertain', 'not_configured') then
    raise exception 'invalid entry issue outcome' using errcode = '22023';
  end if;
  update public.sales s set entry_issue_status = p_outcome, entry_issue_attempted_at = now()
  where s.id = p_sale_id and s.status = 'active' and s.entry_status = 'pending'
    and ((p_outcome = 'created' and s.entry_charge_id is not null)
      or (p_outcome <> 'created' and s.entry_charge_id is null and private.needs_automatic_entry_charge(s.id)));
end; $$;
