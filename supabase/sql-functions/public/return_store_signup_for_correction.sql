CREATE OR REPLACE FUNCTION public.return_store_signup_for_correction(p_id uuid, p_reason text, p_token_hash text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_row public.store_signup_requests; v_invite public.store_signup_invites; v_has_invite boolean;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 500 or coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' then raise exception 'invalid correction' using errcode = '22023'; end if;
  select * into v_row from public.store_signup_requests where id = p_id for update;
  if not found or v_row.status not in ('pending', 'rejected', 'needs_correction') then raise exception 'invalid request state' using errcode = '22023'; end if;
  if exists(select 1 from public.store_signup_requests where parent_request_id = p_id and status in ('pending', 'needs_correction')) then raise exception 'revision already pending' using errcode = '22023'; end if;
  select * into v_invite from public.store_signup_invites where id = v_row.invite_id for share;
  v_has_invite := found;
  update public.store_signup_invites set revoked_at = now() where parent_request_id = p_id and used_at is null and revoked_at is null;
  update public.store_signup_requests set status = 'needs_correction', reason = trim(p_reason), reviewed_at = now(), reviewed_by = (select auth.uid()) where id = p_id;
  insert into public.store_signup_invites(token_hash, label, created_by, expires_at, parent_request_id,
    target_email, segment, segment_other, parent_store_id, commission_rate_bps, monthly_fee_cents, setup_fee_cents)
  values(p_token_hash, 'Correção de cadastro', (select auth.uid()), now() + interval '7 days', p_id,
    case when v_has_invite then v_invite.target_email end, case when v_has_invite then v_invite.segment end,
    case when v_has_invite then v_invite.segment_other end, case when v_has_invite then v_invite.parent_store_id end,
    case when v_has_invite then v_invite.commission_rate_bps end, case when v_has_invite then v_invite.monthly_fee_cents end,
    case when v_has_invite then v_invite.setup_fee_cents end);
  insert into public.admin_management_history(entity, entity_id, operation, reason, before_data, actor_id)
  values('signup', p_id::text, 'returned', trim(p_reason), to_jsonb(v_row), (select auth.uid()));
  insert into public.audit_events(actor_id, event_type, details) values((select auth.uid()), 'store.signup_returned', jsonb_build_object('request_id', p_id, 'reason', trim(p_reason)));
end; $_$;
