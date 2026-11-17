do $$
begin
  if (select monthly_fee_cents from public.platform_settings where singleton = true) is distinct from 12900::bigint then
    raise exception 'Platform monthly fee must be R$129.00';
  end if;
end;
$$;
