CREATE OR REPLACE FUNCTION public.finish_operational_delivery(p_id uuid, p_token uuid, p_outcome text, p_channels jsonb, p_error text DEFAULT NULL::text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare d public.operational_deliveries;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_outcome is null or p_outcome not in ('sent','failed','unknown') or p_channels is null or jsonb_typeof(p_channels) <> 'object'
    or exists(select 1 from jsonb_each_text(p_channels) j where j.key not in ('email','whatsapp') or j.value is null or j.value not in ('accepted','failed','unknown','skipped')) then raise exception 'invalid delivery outcome'; end if;
  select * into d from public.operational_deliveries where id = p_id and claim_token = p_token for update;
  if not found or d.status not in ('reserved','sending','unknown') or (d.status = 'reserved' and p_outcome <> 'failed') then return false; end if;
  if (p_outcome = 'sent') <> exists(select 1 from jsonb_each_text(p_channels) j where j.value = 'accepted')
    or (p_outcome = 'failed' and exists(select 1 from jsonb_each_text(p_channels) j where j.value = 'unknown')) then raise exception 'inconsistent delivery outcome'; end if;
  if p_outcome = 'sent' then perform private.accept_operational_delivery(d); end if;
  update public.operational_deliveries set status = p_outcome, channel_outcomes = p_channels, error_code = p_error,
    accepted_at = case when p_outcome = 'sent' then now() end,
    retry_after = now() + interval '1 hour', updated_at = now() where id = d.id;
  return true;
end; $$;
