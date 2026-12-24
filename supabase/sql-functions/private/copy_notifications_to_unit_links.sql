CREATE OR REPLACE FUNCTION private.copy_notifications_to_unit_links() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  -- Copies are made with this flag set, so they do not fire the trigger again (trigger depth cannot be used: the
  -- original rows are often inserted by other triggers).
  if coalesce(current_setting('app.unit_copy', true), '') = '1' then return null; end if;
  perform set_config('app.unit_copy', '1', true);
  insert into public.user_notifications (user_id, store_id, application_id, event_type, href, details)
  select distinct on (l.user_id, n.store_id, n.application_id, n.event_type)
    l.user_id, n.store_id, n.application_id, n.event_type, n.href, n.details
  from new_rows n
  join public.user_memberships mn on mn.user_id = n.user_id and mn.role in ('store_admin', 'store_staff')
  join public.store_branch_access l on l.store_id = n.store_id
  join public.user_memberships ml on ml.user_id = l.user_id and ml.active and ml.role in ('store_admin', 'store_staff')
    and ml.store_id is distinct from n.store_id
  where not (l.role = 'store_staff' and coalesce(case when mn.store_id = n.store_id then mn.role end,
      (select b.role from public.store_branch_access b where b.user_id = n.user_id and b.store_id = n.store_id)) = 'store_admin')
    and not exists (
    select 1 from new_rows x
    where x.user_id = l.user_id and x.store_id = n.store_id and x.application_id is not distinct from n.application_id
      and x.event_type = n.event_type)
  order by l.user_id, n.store_id, n.application_id, n.event_type;
  perform set_config('app.unit_copy', '', true);
  return null;
end; $$;
