CREATE OR REPLACE FUNCTION private.link_signup_revision() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_parent uuid;
begin
  select parent_request_id into v_parent from public.store_signup_invites where id = new.invite_id;
  if v_parent is not null then
    perform 1 from public.store_signup_requests where id = v_parent and status = 'needs_correction' for update;
    if not found then raise exception 'correction no longer available' using errcode = '22023'; end if;
    new.parent_request_id := v_parent;
    -- The prior request becomes closed history; its original data and review reason are retained.
    update public.store_signup_requests set status = 'rejected' where id = v_parent;
    insert into public.admin_management_history(entity, entity_id, operation, after_data)
    values ('signup', v_parent::text, 'revision_received', jsonb_build_object('revision_id', new.id));
  end if;
  return new;
end; $$;
