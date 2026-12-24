CREATE OR REPLACE FUNCTION public.manage_application_record(p_id uuid, p_action text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v public.applications; v_id uuid := p_id;
begin
  select * into v from public.applications where id = p_id and private.crm_can_application(id) for update;
  if not found or not private.crm_can_manage(v.store_id) then raise exception 'application access denied' using errcode = '42501'; end if;
  if p_action in ('archive','restore') then
    if v.status not in ('rejected','cancelled','sale_completed','expired') then raise exception 'only closed applications can be archived' using errcode = '55000'; end if;
    update public.applications set archived_at = case when p_action = 'archive' then coalesce(archived_at,now()) else null end where id = p_id;
  elsif p_action in ('discard','recover') then
    if (select private.current_store_id()) is distinct from v.store_id or not (select private.store_can('propostas_complementar')) then raise exception 'store selling access required' using errcode = '42501'; end if;
    if v.status <> 'draft' or v.submitted_at is not null or exists (select 1 from public.application_decisions where application_id = p_id)
      or exists (select 1 from public.application_documents where application_id = p_id) or exists (select 1 from public.sales where application_id = p_id) then
      raise exception 'draft has submitted history' using errcode = '55000'; end if;
    if p_action = 'discard' and v.discarded_at is not null then return p_id; end if;
    update public.applications set discarded_at = case when p_action = 'discard' then now() else null end where id = p_id;
  elsif p_action = 'duplicate' then
    if (select private.current_store_id()) is distinct from v.store_id or not (select private.store_can('propostas_complementar')) then raise exception 'store selling access required' using errcode = '42501'; end if;
    perform 1 from public.customers where id = v.customer_id and archived_at is null and private.crm_can_customer(id) for key share;
    if not found then raise exception 'restore customer first' using errcode = '55000'; end if;
    insert into public.applications (store_id, customer_id, request_key, proposed_sale_amount_cents, proposed_entry_cents,
      proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, proposed_first_due_on, sale_description, created_by, consent_at, customer_waiting, buyer_company)
    values (v.store_id, v.customer_id, gen_random_uuid(), v.proposed_sale_amount_cents, v.proposed_entry_cents, v.proposed_installment_count,
      v.proposed_installment_cents, v.proposed_payment_frequency, greatest(v.proposed_first_due_on,(now() at time zone 'America/Sao_Paulo')::date),
      v.sale_description, (select auth.uid()), null, false, v.buyer_company) returning id into v_id;
  else raise exception 'invalid action' using errcode = '22023'; end if;
  insert into public.audit_events(store_id, actor_id, application_id, event_type, details)
    values (v.store_id, (select auth.uid()), p_id, 'application.' || p_action, jsonb_build_object('new_application_id',v_id));
  return v_id;
end; $$;
