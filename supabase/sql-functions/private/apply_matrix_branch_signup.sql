CREATE OR REPLACE FUNCTION private.apply_matrix_branch_signup() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if old.status='pending' and new.status='approved' then
    perform private.lock_matrix_branch_parent(new.matrix_parent_store_id,new.owner_user_id);
    -- The existing stores trigger applies and maintains the matrix payout account.
    update public.stores set parent_store_id=new.matrix_parent_store_id where id=new.store_id and parent_store_id is null;
    if not found then raise exception 'new branch unavailable' using errcode='22023'; end if;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(new.store_id,(select auth.uid()),'store.matrix_branch_linked',
      jsonb_build_object('request_id',new.id,'parent_store_id',new.matrix_parent_store_id));
  end if;
  return new;
end;
$$;
