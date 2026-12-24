CREATE OR REPLACE FUNCTION public.record_credit_second_review(p_application_id uuid, p_decision_id uuid, p_note text DEFAULT ''::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_review record;
  v_reviewer uuid := (select auth.uid());
  v_note text := trim(coalesce(p_note, ''));
begin
  if not (select private.operator_can('credit')) then
    raise exception 'credit operator required' using errcode = '42501';
  end if;
  if length(v_note) > 500 then raise exception 'note too long' using errcode = '22023'; end if;

  perform 1 from public.applications where id = p_application_id for update;
  select * into v_review from private.credit_second_review_target(p_application_id);
  if not found or v_review.decision_id is distinct from p_decision_id then
    raise exception 'decision no longer eligible for second review' using errcode = '22023';
  end if;
  if v_review.first_reviewer_id is not distinct from v_reviewer then
    raise exception 'first reviewer cannot confirm' using errcode = '42501';
  end if;
  if v_review.confirmed_at is not null then return; end if;

  insert into public.application_second_reviews (decision_id, reviewer_id, threshold_cents, note)
  values (p_decision_id, v_reviewer, v_review.threshold_cents, v_note);
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_review.store_id, p_application_id, v_reviewer, 'application.second_review_confirmed',
    jsonb_build_object('decision_id', p_decision_id, 'first_reviewer_id', v_review.first_reviewer_id,
      'threshold_cents', v_review.threshold_cents));
end;
$$;
