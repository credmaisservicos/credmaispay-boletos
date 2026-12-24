CREATE OR REPLACE FUNCTION public.store_save_quotation(p_id uuid, p_request_key uuid, p_customer_id uuid, p_description text, p_amount_cents bigint, p_entry_cents bigint, p_installment_count integer, p_payment_frequency text, p_valid_until date, p_next_contact_on date, p_stage text, p_interest_id uuid DEFAULT NULL::uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=private.store_module_access('agenda_editar'); v_id uuid; v_quote public.store_quotations; v_cpf text; v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  if p_stage is null or p_stage not in ('open','sent','closed') or p_request_key is null then raise exception 'invalid quotation' using errcode='22023'; end if;
  if p_stage <> 'closed' and (p_valid_until is null or p_valid_until<v_today or not isfinite(p_valid_until) or (p_next_contact_on is not null and (p_next_contact_on<v_today or not isfinite(p_next_contact_on)))) then raise exception 'invalid quotation date' using errcode='22023'; end if;
  if p_installment_count is null or p_installment_count>private.store_max_installments(v_store) then raise exception 'installment limit exceeded' using errcode='22023'; end if;
  select cpf into v_cpf from public.customers where id=p_customer_id and store_id=v_store and archived_at is null and private.crm_can_customer(id);
  if not found then raise exception 'customer access denied' using errcode='42501'; end if;
  if p_id is not null then
    select * into v_quote from public.store_quotations where id=p_id and store_id=v_store and (private.store_sees_all() or created_by=(select auth.uid())) for update;
    if not found then raise exception 'quotation access denied' using errcode='42501'; end if;
  end if;
  if p_interest_id is not null then
    perform 1 from public.customer_purchase_interests where id=p_interest_id and store_id=v_store and cpf=v_cpf and stage in ('saved','contacted','quoted') for update;
    if not found then raise exception 'interest access denied' using errcode='42501'; end if;
  end if;
  if p_id is not null then
    if v_quote.interest_id is distinct from p_interest_id then raise exception 'quotation interest is immutable' using errcode='22023'; end if;
    if v_quote.stage='converted' then raise exception 'quotation already converted' using errcode='55000'; end if;
    update public.store_quotations set customer_id=p_customer_id,description=trim(p_description),amount_cents=p_amount_cents,entry_cents=p_entry_cents,
      installment_count=p_installment_count,payment_frequency=p_payment_frequency,valid_until=p_valid_until,next_contact_on=p_next_contact_on,stage=p_stage,updated_at=now() where id=p_id;
    v_id:=p_id;
  else
    insert into public.store_quotations(store_id,customer_id,interest_id,request_key,description,amount_cents,entry_cents,installment_count,payment_frequency,valid_until,next_contact_on,stage,created_by)
    values(v_store,p_customer_id,p_interest_id,p_request_key,trim(p_description),p_amount_cents,p_entry_cents,p_installment_count,p_payment_frequency,p_valid_until,p_next_contact_on,p_stage,(select auth.uid()))
    on conflict(store_id,request_key) do nothing returning id into v_id;
    if v_id is null then select id into v_id from public.store_quotations where store_id=v_store and request_key=p_request_key and (private.store_sees_all() or created_by=(select auth.uid())); end if;
    if v_id is null then raise exception 'request key unavailable' using errcode='42501'; end if;
  end if;
  if p_interest_id is not null then update public.customer_purchase_interests set stage='quoted',updated_at=now() where id=p_interest_id; end if;
  return v_id;
end; $$;
