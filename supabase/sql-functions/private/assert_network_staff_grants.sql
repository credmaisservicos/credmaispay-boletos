CREATE OR REPLACE FUNCTION private.assert_network_staff_grants(p_grants jsonb) RETURNS uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_root uuid := private.network_root_id();
begin
  if v_root is null then raise exception 'network administrator required' using errcode = '42501'; end if;
  if p_grants is null or jsonb_typeof(p_grants) <> 'array' then
    raise exception 'invalid unit grants' using errcode = '22023';
  end if;
  if jsonb_array_length(p_grants) = 0 or exists (
    select 1 from jsonb_to_recordset(p_grants) g(store_id uuid, profile text, permissions jsonb)
    where g.store_id is null or g.profile is null or g.profile not in ('gerente', 'vendedor', 'caixa')
      or not coalesce(private.valid_staff_permissions(g.permissions), false)
  ) or exists (
    select 1 from jsonb_to_recordset(p_grants) g(store_id uuid)
    group by g.store_id having count(*) > 1
  ) then raise exception 'invalid unit grants' using errcode = '22023'; end if;
  if exists (
    select g.store_id from jsonb_to_recordset(p_grants) g(store_id uuid)
    except select n.store_id from private.network_units() n
  ) then raise exception 'unit outside active network' using errcode = '42501'; end if;
  return v_root;
end;
$$;
