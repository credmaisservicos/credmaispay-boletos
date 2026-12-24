CREATE OR REPLACE FUNCTION public.review_company_application(p_application_id uuid, p_action text, p_reason text, p_approved_sale_amount_cents bigint, p_approved_entry_cents bigint, p_approved_installment_count integer, p_approved_addon_rate_bps integer, p_valid_until date, p_requested_documents text[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_app public.applications; v_customer public.customers; v_document uuid;
begin
  if (select auth.role()) is distinct from 'authenticated' or not (select private.operator_can('credit')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  select * into v_app from public.applications where id=p_application_id for update;
  if not found or v_app.buyer_company is null or p_action is distinct from 'approved' then
    raise exception 'invalid company approval' using errcode = '22023';
  end if;
  select * into v_customer from public.customers where id=v_app.customer_id and store_id=v_app.store_id;
  select d.id into v_document from public.application_documents d
    where d.application_id=v_app.id and d.store_id=v_app.store_id and d.active
      and d.document_type='other_income' and d.storage_removed_at is null
      and exists(select 1 from storage.objects o where o.bucket_id='application-documents' and o.name=d.object_path)
    order by d.created_at desc, d.id limit 1;
  if v_document is null or v_customer.id is null then
    raise exception 'company authority document required' using errcode='22023';
  end if;
  update public.applications set company_rep_verification=jsonb_build_object(
    'document_id',v_document,'verified_at',now(),'verified_by',(select auth.uid()),
    'representative_name',v_customer.full_name,'representative_cpf',v_customer.cpf
  ) where id=v_app.id;
  perform public.review_application(p_application_id,p_action,p_reason,p_approved_sale_amount_cents,
    p_approved_entry_cents,p_approved_installment_count,p_approved_addon_rate_bps,p_valid_until,p_requested_documents);
  insert into public.audit_events (store_id,application_id,actor_id,event_type,details)
  values(v_app.store_id,v_app.id,(select auth.uid()),'company.representative_verified',jsonb_build_object('document_id',v_document));
end; $$;
