CREATE OR REPLACE FUNCTION private.platform_tariff_periods() RETURNS TABLE(period daterange, monthly_fee_cents bigint, setup_fee_cents bigint)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with changes as materialized (
    select effective_on,previous_values,next_values from private.platform_tariff_releases where applied_at is not null
  ), timeline as (
    select coalesce((select (c.previous_values->>'monthly_fee_cents')::bigint from changes c order by effective_on limit 1),s.monthly_fee_cents) as monthly,
      coalesce((select (c.previous_values->>'setup_fee_cents')::bigint from changes c order by effective_on limit 1),s.setup_fee_cents) as setup,
      '-infinity'::date as starts from public.platform_settings s where singleton
    union all
    select (c.next_values->>'monthly_fee_cents')::bigint,(c.next_values->>'setup_fee_cents')::bigint,c.effective_on from changes c
  )
  select daterange(starts,lead(starts) over (order by starts),'[)'),monthly,setup from timeline;
$$;
