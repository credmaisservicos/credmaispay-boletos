CREATE OR REPLACE FUNCTION public.store_convert_quotation(p_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=private.store_module_access('agenda_editar'); q public.store_quotations; v_id uuid; v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.store_can('propostas_criar')) then raise exception 'access denied' using errcode = '42501'; end if;
  select * into q from public.store_quotations where id=p_id and store_id=v_store and (private.store_sees_all() or created_by=(select auth.uid())) for update;
  if not found then raise exception 'quotation access denied' using errcode='42501'; end if;
  if q.application_id is not null then return q.application_id; end if;
  if q.interest_id is not null then
    perform 1 from public.customer_purchase_interests where id=q.interest_id for update;
    if exists(select 1 from public.customer_purchase_interests where id=q.interest_id and stage='cancelled') then raise exception 'customer cancelled interest; reconfirm first' using errcode='55000'; end if;
  end if;
  if q.stage not in ('open','sent') or q.valid_until<v_today then raise exception 'quotation closed or expired' using errcode='55000'; end if;
  perform 1 from public.customers where id=q.customer_id and store_id=v_store and archived_at is null and private.crm_can_customer(id) for key share;
  if not found then raise exception 'restore customer first' using errcode='55000'; end if;
  -- Principal only: the native form recomputes the current rate before any submission.
  insert into public.applications(store_id,customer_id,request_key,status,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_payment_frequency,proposed_first_due_on,sale_description,store_notes,created_by,consent_at,customer_waiting)
  values(v_store,q.customer_id,gen_random_uuid(),'draft',q.amount_cents,q.entry_cents,q.installment_count,
    (q.amount_cents-q.entry_cents+q.installment_count-1)/q.installment_count,q.payment_frequency,
    v_today+case q.payment_frequency when 'weekly' then 7 when 'fortnightly' then 15 else 30 end,q.description,
    'Origem: orçamento. Rever cadastro, taxas atuais e condições antes de enviar.',(select auth.uid()),null,false) returning id into v_id;
  update public.store_quotations set application_id=v_id,stage='converted',updated_at=now() where id=q.id;
  insert into public.audit_events(store_id,actor_id,application_id,event_type,details) values(v_store,(select auth.uid()),v_id,'quotation.converted',jsonb_build_object('quotation_id',q.id));
  return v_id;
end; $$;
