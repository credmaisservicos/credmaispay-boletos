CREATE OR REPLACE FUNCTION public.resolve_operational_delivery(p_id uuid, p_updated_at timestamp with time zone, p_outcome text, p_note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare d public.operational_deliveries; v_status text;
begin
  if not (select private.operator_can('admin')) then raise exception 'administrator required' using errcode = '42501'; end if;
  if p_note is null or length(trim(p_note)) not between 10 and 1000 or p_outcome is null or p_outcome not in ('retry','sent','not_sent','cancel') then raise exception 'invalid recovery'; end if;
  select * into d from public.operational_deliveries where id = p_id for update;
  if not found or d.updated_at is distinct from p_updated_at or d.status not in ('failed','unknown') then raise exception 'delivery changed' using errcode = '40001'; end if;
  if p_outcome = 'retry' and d.status <> 'failed' then raise exception 'unknown delivery requires evidence'; end if;
  if p_outcome in ('sent','not_sent') and d.status <> 'unknown' then raise exception 'only unknown deliveries require reconciliation'; end if;
  v_status := case p_outcome when 'sent' then 'sent' when 'cancel' then 'cancelled' else 'pending' end;
  if p_outcome = 'sent' then perform private.accept_operational_delivery(d); end if;
  update public.operational_deliveries set status = v_status, claim_token = gen_random_uuid(), retry_after = now(), updated_at = now(),
    accepted_at = case when p_outcome = 'sent' then now() else accepted_at end where id = d.id;
  insert into public.audit_events(actor_id,event_type,details) values((select auth.uid()),'delivery.resolved',
    jsonb_build_object('delivery_id',d.id,'kind',d.kind,'previous_status',d.status,'outcome',p_outcome,'note',trim(p_note)));
end; $$;
