CREATE OR REPLACE FUNCTION private.sales_field_commission() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_agent public.field_agents; v_coord public.field_agents;
begin
  select a.* into v_agent from public.applications ap join public.field_agents a on a.user_id = ap.field_agent_id
  where ap.id = new.application_id;
  if not found then return new; end if;
  if v_agent.commission_rate_bps > 0 then
    insert into public.field_commissions (sale_id, agent_id, kind, base_cents, rate_bps, amount_cents)
    values (new.id, v_agent.user_id, 'sale', new.sale_amount_cents, v_agent.commission_rate_bps,
      round(new.sale_amount_cents::numeric * v_agent.commission_rate_bps / 10000)::bigint)
    on conflict do nothing;
  end if;
  if v_agent.coordinator_id is not null then
    select * into v_coord from public.field_agents where user_id = v_agent.coordinator_id;
    if found and v_coord.override_rate_bps > 0 then
      insert into public.field_commissions (sale_id, agent_id, kind, base_cents, rate_bps, amount_cents)
      values (new.id, v_coord.user_id, 'override', new.sale_amount_cents, v_coord.override_rate_bps,
        round(new.sale_amount_cents::numeric * v_coord.override_rate_bps / 10000)::bigint)
      on conflict do nothing;
    end if;
  end if;
  return new;
end; $$;
