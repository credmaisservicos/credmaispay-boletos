CREATE OR REPLACE FUNCTION private.store_agenda_context(p_kind text, p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=private.store_module_access('agenda_ler');v jsonb;
begin
 if p_kind in('quotation_contact','quotation_expiry') then
  select jsonb_build_object('store_id',q.store_id,'due_on',case when p_kind='quotation_expiry' then q.valid_until else q.next_contact_on end,
   'version',md5(to_jsonb(q)::text),'open',q.stage in('open','sent')) into v
  from public.store_quotations q where q.id=p_id and q.store_id=v_store
   and (private.store_sees_all() or q.created_by=(select auth.uid())) and private.crm_can_customer(q.customer_id);
 elsif p_kind='interest' then
  select jsonb_build_object('store_id',i.store_id,'due_on',i.next_contact_on,'version',md5(to_jsonb(i)::text),'open',i.stage in('saved','contacted')) into v
  from public.customer_purchase_interests i where i.id=p_id and i.store_id=v_store
   and (private.store_sees_all() or exists(select 1 from public.customers c where c.store_id=v_store and c.cpf=i.cpf and c.archived_at is null and private.crm_can_customer(c.id)));
 elsif p_kind='aftersale' then
  select jsonb_build_object('store_id',e.store_id,'due_on',e.scheduled_on,'sale_id',e.sale_id,
   'version',md5(to_jsonb(e)::text||coalesce(u.id::text,'')),
   'open',coalesce(u.status,e.kind) in('delivery_scheduled','exchange_requested','return_requested','in_review')
     and not exists(select 1 from public.store_aftersale_events newer where newer.sale_id=e.sale_id and (newer.created_at,newer.id)>(e.created_at,e.id))) into v
  from public.store_aftersale_events e join public.sales s on s.id=e.sale_id and s.store_id=v_store
  left join lateral(select f.id,f.status from public.case_followup_updates f where f.event_id=e.id order by f.created_at desc,f.id desc limit 1)u on true
  where e.id=p_id and e.store_id=v_store and private.crm_can_application(s.application_id);
 end if;
 if v is null then raise exception 'agenda source unavailable' using errcode='42501';end if;
 return v;
end$$;
