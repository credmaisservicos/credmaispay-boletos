CREATE OR REPLACE FUNCTION private.settings_values_for_review(p_store uuid, p_keys jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare v_current jsonb;
begin
  if p_store is null then
    select to_jsonb(s) into strict v_current from public.platform_settings s where singleton for update;
  else
    select to_jsonb(s) into strict v_current from public.stores s where id=p_store for update;
  end if;
  if exists(select 1 from jsonb_object_keys(p_keys) k(key) where not (v_current ? k.key)) then
    raise exception 'invalid setting' using errcode='22023';
  end if;
  return (select jsonb_object_agg(k.key,v_current->k.key) from jsonb_object_keys(p_keys) k(key));
end;
$$;
