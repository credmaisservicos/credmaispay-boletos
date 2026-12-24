CREATE OR REPLACE FUNCTION private.set_store_billing_start() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.billing_start_on is null then
    new.billing_start_on := (coalesce(new.created_at, now()) at time zone 'America/Sao_Paulo')::date
      + coalesce((select s.trial_days from public.platform_settings s where s.singleton), 30);
  end if;
  return new;
end;
$$;
