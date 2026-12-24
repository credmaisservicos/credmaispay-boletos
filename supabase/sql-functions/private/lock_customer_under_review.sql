CREATE OR REPLACE FUNCTION private.lock_customer_under_review() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) = 'service_role' then return new; end if;
  if (to_jsonb(new) - 'archived_at' - 'updated_at') = (to_jsonb(old) - 'archived_at' - 'updated_at') then return new; end if;
  if exists (select 1 from public.applications a where a.customer_id = old.id and (a.status in ('submitted','in_review')
      or (a.status = 'approved' and exists (select 1 from public.application_decisions d where d.application_id = a.id and d.action = 'approved'
        and d.valid_until >= (now() at time zone 'America/Sao_Paulo')::date and d.created_at = (select max(d2.created_at) from public.application_decisions d2 where d2.application_id = a.id))))) then
    raise exception 'customer has a request under review or approved' using errcode = '55000';
  end if;
  return new;
end; $$;
