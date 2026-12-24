CREATE OR REPLACE FUNCTION public.set_member_display_name(p_user_id uuid, p_name text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id()); v_name text := nullif(trim(coalesce(p_name, '')), '');
begin
  if v_name is not null and length(v_name) not between 2 and 80 then raise exception 'invalid name' using errcode = '22023'; end if;
  if p_user_id = (select auth.uid()) then update public.user_memberships set display_name = v_name where user_id = p_user_id; return; end if;
  perform private.assert_primary_unit_admin();
  update public.user_memberships set display_name = v_name where user_id = p_user_id and store_id = v_store and role in ('store_admin', 'store_staff');
  if not found then raise exception 'member not found' using errcode = 'P0002'; end if;
end; $$;
