-- Generated from supabase/sql-functions by scripts/sql-function-files.mjs. Grants and drops go below by hand.

-- function: private.operator_attachment_access_allowed
CREATE OR REPLACE FUNCTION private.operator_attachment_access_allowed() RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  select (select private.is_operator())
    and exists (
      select 1
      from public.user_memberships m
      where m.user_id = (select auth.uid())
        and m.active
        and m.role = 'operator'
        and m.operator_role in ('admin', 'analyst', 'finance')
    )
    and not (select public.store_access_terms_required());
$$;
-- end function: private.operator_attachment_access_allowed

-- function: private.operator_customer_attachment_access
CREATE OR REPLACE FUNCTION private.operator_customer_attachment_access(p_id uuid, p_request_id uuid)
RETURNS TABLE (object_path text, mime_type text, storage_removed_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
declare v_attachment public.customer_request_attachments;
begin
  if not (select private.operator_attachment_access_allowed()) then
    raise exception 'operator attachment access required' using errcode = '42501';
  end if;

  select a.* into v_attachment
  from public.customer_request_attachments a
  where a.id = p_id and a.request_id = p_request_id
  for share;
  if not found then return; end if;

  if v_attachment.storage_removed_at is null then
    begin
      insert into public.audit_events (actor_id, event_type, details)
      values (
        (select auth.uid()),
        'customer_attachment.accessed',
        jsonb_build_object('attachment_id', v_attachment.id, 'request_id', v_attachment.request_id)
      );
    exception when others then
      raise exception 'customer attachment access audit failed' using errcode = 'P0A01';
    end;
  end if;

  return query select v_attachment.object_path, v_attachment.mime_type, v_attachment.storage_removed_at;
end;
$$;
-- end function: private.operator_customer_attachment_access

revoke all on function private.operator_customer_attachment_access(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function private.operator_customer_attachment_access(uuid, uuid) to authenticated;
revoke all on function private.operator_attachment_access_allowed() from public, anon, authenticated, service_role;
grant execute on function private.operator_attachment_access_allowed() to authenticated;
