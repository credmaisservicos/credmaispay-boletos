CREATE OR REPLACE FUNCTION public.reserve_support_assistant() RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_user uuid := (select auth.uid());
  v_day date := (now() at time zone 'UTC')::date;
  v_user_key text := 'user:' || v_user::text;
begin
  if not (select private.is_operator()) and (select private.current_store_id()) is null then raise exception 'access denied' using errcode = '42501'; end if;
  if v_user is null or (select private.current_store_id()) is null then return false; end if;
  insert into private.support_assistant_usage (bucket, usage_day, calls)
  values (v_user_key, v_day, 1)
  on conflict (bucket, usage_day) do update set calls = support_assistant_usage.calls + 1
    where support_assistant_usage.calls < 25;
  if not found then return false; end if;
  insert into private.support_assistant_usage (bucket, usage_day, calls)
  values ('daily', v_day, 1)
  on conflict (bucket, usage_day) do update set calls = support_assistant_usage.calls + 1
    where support_assistant_usage.calls < 600;
  return found;
end$$;
