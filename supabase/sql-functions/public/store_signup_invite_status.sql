CREATE OR REPLACE FUNCTION public.store_signup_invite_status(p_token text) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((
    select jsonb_build_object('valid', i.used_at is null and i.revoked_at is null and i.expires_at > now(),
      'used', i.used_at is not null, 'label', i.label, 'segment', coalesce(i.segment, 'otica'),
      'segmentOther', i.segment_other, 'sharedPayout', i.parent_store_id is not null)
      || case when i.parent_request_id is not null and i.used_at is null and i.revoked_at is null and i.expires_at > now() then coalesce((
        select jsonb_build_object('correction', true, 'reason', r.reason, 'prefill', r.data - 'cnpj_card_object_path' - 'slug' - 'owner_cpf' - 'responsible_cpf'
          - 'responsible_email' - 'email' - 'payout_pix_key' - 'payout_pix_key_type')
        from public.store_signup_requests r where r.id = i.parent_request_id and r.status = 'needs_correction'), '{}'::jsonb)
      else '{}'::jsonb end
    from public.store_signup_invites i where i.token_hash = private.signup_token_hash(p_token)
  ), jsonb_build_object('valid', false, 'used', false));
$$;
