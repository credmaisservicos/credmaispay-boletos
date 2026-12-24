CREATE OR REPLACE FUNCTION public.reopen_reconciliation_review(p_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.reconciliation_reviews;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_row from public.reconciliation_reviews where id = p_id for update;
  if not found or v_row.reopened_at is not null then raise exception 'review already reopened or missing' using errcode = '22023'; end if;
  update public.reconciliation_reviews set reopened_at = now(), reopened_by = (select auth.uid()), reopen_reason = trim(p_reason) where id = p_id;
  insert into public.audit_events(actor_id, event_type, details)
  values((select auth.uid()), 'reconciliation.reopened', jsonb_build_object('review_id', v_row.id, 'kind', v_row.kind,
    'ref', v_row.ref, 'previous_note', v_row.note, 'previous_reviewed_by', v_row.reviewed_by, 'previous_reviewed_at', v_row.created_at, 'reason', trim(p_reason)));
end $$;
