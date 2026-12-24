CREATE OR REPLACE FUNCTION public.withdraw_agreement_proposal(p_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.agreement_proposals; v_application_id uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_row from public.agreement_proposals where id = p_id for update;
  if not found then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  if v_row.status <> 'pending' and not (v_row.status = 'accepted' and v_row.origin = 'customer') then
    raise exception 'proposal is not pending' using errcode = '22023';
  end if;
  update public.agreement_proposals set status = 'expired' where id = v_row.id;
  select application_id into v_application_id from public.sales where id = v_row.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_row.store_id, v_application_id, (select auth.uid()), 'agreement.proposal_withdrawn',
    jsonb_build_object('proposal_id', v_row.id, 'total_cents', v_row.total_cents, 'reason', trim(p_reason), 'origin', v_row.origin));
end $$;
