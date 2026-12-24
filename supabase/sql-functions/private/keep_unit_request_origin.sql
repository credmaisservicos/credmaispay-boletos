CREATE OR REPLACE FUNCTION private.keep_unit_request_origin() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_parent public.store_signup_requests;
begin
  select * into v_parent from public.store_signup_requests where id=new.parent_request_id;
  if found and v_parent.origin='unit' then
    new.origin:='unit';
    new.owner_user_id:=v_parent.owner_user_id;
    new.invite_id:=null;
    new.matrix_parent_store_id:=v_parent.matrix_parent_store_id;
  end if;
  return new;
end;
$$;
