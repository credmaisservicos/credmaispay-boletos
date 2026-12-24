CREATE OR REPLACE FUNCTION private.publish_store_application_refresh() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=case when tg_op='DELETE' then old.store_id else new.store_id end;
  v_staff uuid:=case when tg_op='DELETE' then old.created_by else new.created_by end;
begin
  insert into public.store_application_refresh(store_id,staff_user_id) values(v_store,null)
    on conflict(store_id,staff_user_id) do update set changed_at=excluded.changed_at;
  if v_staff is not null then
    insert into public.store_application_refresh(store_id,staff_user_id) values(v_store,v_staff)
      on conflict(store_id,staff_user_id) do update set changed_at=excluded.changed_at;
  end if;
  return null;
end; $$;
