CREATE OR REPLACE FUNCTION private.works_outside_network(p_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select m.store_id from public.user_memberships m where m.user_id = p_user_id
    union select l.store_id from public.store_branch_access l where l.user_id = p_user_id
    except select n.store_id from public.my_store_network() n
  )
$$;
