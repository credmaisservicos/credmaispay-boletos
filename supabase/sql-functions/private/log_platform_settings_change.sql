CREATE OR REPLACE FUNCTION private.log_platform_settings_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_old jsonb := to_jsonb(old) - 'updated_at' - 'updated_by'; v_new jsonb := to_jsonb(new) - 'updated_at' - 'updated_by'; v_diff jsonb;
begin
  select jsonb_object_agg(e.key, jsonb_build_object('de', v_old -> e.key, 'para', e.value)) into v_diff
  from jsonb_each(v_new) e where (v_old -> e.key) is distinct from e.value;
  if v_diff is not null then
    insert into public.security_events (actor_id, event_type, details) values ((select auth.uid()), 'settings.changed', v_diff);
  end if;
  return new;
end $$;
