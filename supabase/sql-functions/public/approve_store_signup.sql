CREATE OR REPLACE FUNCTION public.approve_store_signup(p_request_id uuid, p_slug text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_request public.store_signup_requests;
  v_invite public.store_signup_invites;
  v_parent public.stores;
  v_id uuid;
  v_slug text := lower(trim(coalesce(p_slug, '')));
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_request from public.store_signup_requests where id = p_request_id for update;
  if not found or v_request.status <> 'pending' then raise exception 'request not pending' using errcode = '22023'; end if;
  if v_slug !~ '^[a-z0-9-]{2,120}$' then raise exception 'invalid slug' using errcode = '22023'; end if;
  if v_request.owner_user_id is not null and not private.is_unit_owner(v_request.owner_user_id) then
    raise exception 'owner not eligible' using errcode = '22023';
  end if;
  if v_request.invite_id is not null then
    select * into v_invite from public.store_signup_invites where id = v_request.invite_id for share;
    if v_invite.target_email is not null and lower(trim(v_request.data ->> 'responsible_email')) is distinct from v_invite.target_email then
      raise exception 'invite email mismatch' using errcode = '22023';
    end if;
    v_request.data := v_request.data || jsonb_build_object('segment', coalesce(v_invite.segment, 'otica'), 'segment_other', coalesce(v_invite.segment_other, ''));
    if v_invite.parent_store_id is not null then
      v_request.data := v_request.data - 'payout_pix_key' - 'payout_pix_key_type';
      select * into v_parent from public.stores where id = v_invite.parent_store_id for share;
      if not found or not v_parent.active or v_parent.parent_store_id is not null or v_parent.segment is distinct from 'otica'
        or v_parent.payout_method is distinct from 'pix' or nullif(trim(v_parent.payout_destination), '') is null
        or v_parent.payout_pix_key_type is null then
        raise exception 'parent store payout unavailable' using errcode = '22023';
      end if;
    end if;
  end if;
  insert into public.stores (name, slug) values (trim(v_request.data ->> 'name'), v_slug) returning id into v_id;
  perform private.apply_store_registration(v_id, v_request.data, v_request.owner_user_id);
  if v_invite.parent_store_id is not null or v_invite.commission_rate_bps is not null
    or v_invite.monthly_fee_cents is not null or v_invite.setup_fee_cents is not null then
    update public.stores set
      parent_store_id = v_invite.parent_store_id,
      payout_method = case when v_invite.parent_store_id is not null then v_parent.payout_method else payout_method end,
      payout_destination = case when v_invite.parent_store_id is not null then v_parent.payout_destination else payout_destination end,
      payout_pix_key_type = case when v_invite.parent_store_id is not null then v_parent.payout_pix_key_type else payout_pix_key_type end,
      commission_rate_bps = coalesce(v_invite.commission_rate_bps, commission_rate_bps),
      monthly_fee_cents = coalesce(v_invite.monthly_fee_cents, monthly_fee_cents),
      setup_fee_cents = coalesce(v_invite.setup_fee_cents, setup_fee_cents),
      monthly_fee_since = case when v_invite.monthly_fee_cents is not null then (now() at time zone 'America/Sao_Paulo')::date else monthly_fee_since end
    where id = v_id;
  end if;
  update public.store_signup_requests set status = 'approved', reviewed_by = (select auth.uid()), reviewed_at = now(), store_id = v_id
  where id = p_request_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_id, (select auth.uid()), 'store.created', jsonb_build_object('complete', true, 'signup_request_id', p_request_id,
    'unit_of_owner', v_request.owner_user_id, 'parent_store_id', v_invite.parent_store_id,
    'fee_overrides', jsonb_build_object('commission_rate_bps', v_invite.commission_rate_bps,
      'monthly_fee_cents', v_invite.monthly_fee_cents, 'setup_fee_cents', v_invite.setup_fee_cents)));
  if v_request.owner_user_id is not null then
    insert into public.store_branch_access (user_id, store_id, role, created_by)
    values (v_request.owner_user_id, v_id, 'store_admin', (select auth.uid()));
  end if;
  return v_id;
end; $_$;
