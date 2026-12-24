CREATE OR REPLACE FUNCTION public.review_contract_identity(p_id uuid, p_decision text, p_reason text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_review record; v_actor uuid := (select auth.uid());
begin
  if not (select private.operator_can('credit')) then raise exception 'access denied' using errcode = '42501'; end if;
  if p_decision is null or p_decision not in ('approved', 'retry')
    or length(trim(coalesce(p_reason, ''))) not between 5 and 300 then return 'invalid'; end if;
  select * into v_review from private.active_contract_identity_reviews() where id = p_id;
  if not found then return 'closed'; end if;
  perform 1 from public.sales where id = v_review.sale_id for update;
  perform 1 from public.sale_contracts where sale_id = v_review.sale_id for update;
  select * into v_review from private.active_contract_identity_reviews() where id = p_id;
  if not found then return 'closed'; end if;
  if p_decision = 'approved' and exists (
    select 1 from unnest(array['document', 'frame-0', 'frame-1', 'frame-2']
      || case when v_review.has_back then array['document-back'] else array[]::text[] end) as files(artifact)
    where not exists (
      select 1 from public.audit_events e where e.store_id = v_review.store_id and e.application_id = v_review.application_id
        and e.actor_id = v_actor and e.event_type = 'contract.identity_evidence_opened'
        and e.details->>'capture_id' = p_id::text and e.details->>'artifact' = files.artifact
    ) or not exists (
      select 1 from storage.objects where bucket_id = 'contract-identity' and name = p_id || '/' || files.artifact
    )
  ) then return 'review_incomplete'; end if;
  update private.contract_identity_verifications set review_state = p_decision, reviewed_at = now(), reviewed_by = v_actor,
    review_reason = trim(p_reason), verified_at = case when p_decision = 'approved' then now() end
  where id = p_id and review_state = 'pending';
  if not found then return 'closed'; end if;
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values (v_review.store_id, v_review.application_id, v_actor, 'contract.identity_reviewed',
    jsonb_build_object('capture_id', p_id, 'sale_id', v_review.sale_id, 'decision', p_decision));
  return p_decision;
end;
$$;
