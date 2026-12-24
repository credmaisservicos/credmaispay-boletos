CREATE OR REPLACE FUNCTION private.store_reporting_team(p_store uuid) RETURNS TABLE(user_id uuid, name text, email text, role text, active boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select m.user_id, coalesce(nullif(m.display_name,''),nullif(u.raw_user_meta_data->>'full_name',''),split_part(u.email::text,'@',1),'Pessoa da loja'),
    u.email::text, case when m.store_id=p_store then m.role else b.role end, m.active
  from public.user_memberships m join auth.users u on u.id=m.user_id
  left join public.store_branch_access b on b.user_id=m.user_id and b.store_id=p_store
  where m.role in ('store_admin','store_staff') and (m.store_id=p_store or b.store_id is not null);
$$;
