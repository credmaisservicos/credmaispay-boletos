CREATE OR REPLACE FUNCTION public.record_customer_contract_face_result(p_id uuid, p_face text, p_spoof text, p_evidence jsonb) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_review record; v_approved boolean;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_face is null or p_spoof is null or p_face not in ('verified','failed','inconclusive','unavailable') or p_spoof not in ('no_signal','suspect','inconclusive','unavailable')
    or p_evidence is null or jsonb_typeof(p_evidence)<>'object' or pg_column_size(p_evidence)>4000 then raise exception 'invalid evidence' using errcode='22023'; end if;
  select e.id,e.sale_id,s.store_id,s.application_id into v_review from private.contract_identity_verifications e
    join public.sales s on s.id=e.sale_id and s.status='active'
    join public.sale_contracts sc on sc.sale_id=s.id and sc.status='pending' and sc.identity_required
      and sc.template_version=e.template_version and sc.body_sha256=e.body_sha256
    where e.id=p_id and e.consent_version=5 and e.review_state='pending' and e.portal_link_id is null and e.valid_until>now();
  if not found then return 'closed'; end if;
  perform 1 from public.sales where id=v_review.sale_id and status='active' for update;
  if not found then return 'closed'; end if;
  perform 1 from public.sale_contracts where sale_id=v_review.sale_id and status='pending' and identity_required for update;
  if not found then return 'closed'; end if;
  select e.id,e.sale_id,s.store_id,s.application_id into v_review from private.contract_identity_verifications e
    join public.sales s on s.id=e.sale_id and s.status='active'
    join public.sale_contracts sc on sc.sale_id=s.id and sc.status='pending' and sc.identity_required
      and sc.template_version=e.template_version and sc.body_sha256=e.body_sha256
    where e.id=p_id and e.consent_version=5 and e.review_state='pending' and e.portal_link_id is null and e.valid_until>now();
  if not found then return 'closed'; end if;
  v_approved:=p_face='verified' and p_spoof='no_signal';
  if v_approved then
    update private.contract_identity_verifications set review_state='approved',reviewed_at=now(),review_reason='Conferência facial compatível e sem sinal de fraude.',verified_at=now()
    where id=p_id and review_state='pending';
    if not found then return 'closed'; end if;
  end if;
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_review.store_id,v_review.application_id,null,'contract.identity_auto_checked',
    jsonb_build_object('capture_id',p_id,'sale_id',v_review.sale_id,'face',p_face,'spoof',p_spoof,'approved',v_approved,'evidence',p_evidence));
  if v_approved then
    insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
    values(v_review.store_id,v_review.application_id,null,'contract.identity_reviewed',jsonb_build_object('capture_id',p_id,'sale_id',v_review.sale_id,'decision','approved','automatic',true));
    return 'approved';
  end if;
  return 'pending';
end;
$$;
