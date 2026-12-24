CREATE OR REPLACE FUNCTION public.record_collection_contact(p_sale_id uuid, p_installment_id uuid, p_channel text, p_outcome text, p_promised_on date, p_note text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_sale public.sales; v_id uuid; v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_scoped boolean:=private.operator_function_can('record_collection_contact');
begin
  if not ((select private.operator_can('finance')) or v_scoped) then raise exception 'operator access required' using errcode='42501'; end if;
  select * into v_sale from public.sales where id=p_sale_id;
  if not found then raise exception 'sale not found' using errcode='22023'; end if;
  if v_scoped and not exists(select 1 from private.operator_function_overdue_sales where id=p_sale_id) then
    raise exception 'sale outside collections queue' using errcode='42501'; end if;
  if p_installment_id is not null and not exists(select 1 from public.installments where id=p_installment_id and sale_id=p_sale_id
    and (not v_scoped or (status not in ('paid','cancelled') and agreement_id is null and due_on<v_today))) then
    raise exception 'installment not found' using errcode='22023'; end if;
  if p_outcome in ('promised','callback') then
    if p_promised_on is null or p_promised_on<v_today or p_promised_on>v_today+60 then raise exception 'invalid date' using errcode='22023'; end if;
  elsif p_promised_on is not null then raise exception 'date only for promises' using errcode='22023'; end if;
  insert into public.collection_contacts(store_id,sale_id,installment_id,channel,outcome,promised_on,note,created_by)
  values(v_sale.store_id,v_sale.id,p_installment_id,p_channel,p_outcome,p_promised_on,nullif(trim(coalesce(p_note,'')),''),(select auth.uid()))
  returning id into v_id;
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_sale.store_id,v_sale.application_id,(select auth.uid()),'collection.contact',
    jsonb_build_object('contact_id',v_id,'channel',p_channel,'outcome',p_outcome,'promised_on',p_promised_on));
  return v_id;
end $$;
