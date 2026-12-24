CREATE OR REPLACE FUNCTION public.create_network_notice(p_title text, p_body text, p_store_ids uuid[]) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_root uuid := (select private.network_root_id()); v_ids uuid[]; v_id uuid;
begin
  select array_agg(distinct x) into v_ids from unnest(coalesce(p_store_ids, '{}')) x;
  if v_root is null or v_ids is null
    or exists (select 1 from unnest(v_ids) x where not exists (select 1 from private.network_units() u where u.store_id = x)) then
    raise exception 'network administration required' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_title, ''))) not between 3 and 120 or length(trim(coalesce(p_body, ''))) not between 3 and 4000 then
    raise exception 'invalid notice' using errcode = '22023';
  end if;
  insert into public.network_notices(root_store_id, title, body, store_ids, created_by)
  values (v_root, trim(p_title), trim(p_body), v_ids, (select auth.uid())) returning id into v_id;
  insert into public.audit_events(store_id, actor_id, event_type, details)
  values (v_root, (select auth.uid()), 'network.notice_sent', jsonb_build_object('notice_id', v_id, 'units', cardinality(v_ids)));
  return v_id;
end; $$;
