CREATE OR REPLACE FUNCTION public.revert_platform_settings(p_event uuid, p_keys text[]) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_diff jsonb;
  v_after jsonb;
  v_expected jsonb;
  v_current jsonb;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  perform private.require_settings_confirmation();
  if not coalesce(p_keys && private.platform_tariff_keys(),false) then
    return private.request_revert_platform_settings_before_tariff_vigency(p_event,p_keys);
  end if;
  if not (p_keys <@ private.platform_tariff_keys()) or cardinality(p_keys)>5 or array_position(p_keys,null) is not null then
    raise exception 'invalid tariff history selection' using errcode='22023';
  end if;
  select details into strict v_diff from public.security_events where id=p_event and event_type='settings.changed';
  if exists(select 1 from unnest(p_keys) k(key) where not coalesce((v_diff->k.key) ?& array['de','para'],false)) then
    raise exception 'invalid setting history' using errcode='22023';
  end if;
  select jsonb_object_agg(k.key,v_diff->k.key->'de'),jsonb_object_agg(k.key,v_diff->k.key->'para')
    into v_after,v_expected from unnest(p_keys) k(key);
  v_current:=private.settings_values_for_review(null,v_after);
  if v_current is distinct from v_expected then raise exception 'setting changed again' using errcode='55000'; end if;
  return private.request_platform_tariff_release('setting:revert',v_after,v_today+private.store_terms_change_notice_days(),p_event);
end;
$$;
