-- Store signup tracking and corrections without retyping.
-- 1) Each submission can carry a tracking token (only its SHA-256 hash is stored); the owner follows the status by link.
-- 2) A correction link opens the form filled with the previous submission and shows the reason.

alter table public.store_signup_requests add column status_token_hash text unique
  check (status_token_hash is null or status_token_hash ~ '^[0-9a-f]{64}$');

-- The server attaches the tracking token right after the submission it just made (service role only, once, within minutes).
create function public.attach_store_signup_status_token(p_request_id uuid, p_token_hash text)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' then raise exception 'invalid token' using errcode = '22023'; end if;
  update public.store_signup_requests set status_token_hash = p_token_hash
  where id = p_request_id and status_token_hash is null and submitted_at > now() - interval '10 minutes';
  if not found then raise exception 'request not available' using errcode = '22023'; end if;
end; $$;

-- Public, by tracking token: follows corrections to the latest submission and returns only the store name,
-- status, dates and the review note shown to the owner (correction or rejection reason). Never the submitted data.
create function public.store_signup_public_status(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_row public.store_signup_requests; v_next public.store_signup_requests; v_depth integer := 0;
begin
  if coalesce(p_token, '') !~ '^[A-Za-z0-9_-]{32}$' then return jsonb_build_object('found', false); end if;
  select * into v_row from public.store_signup_requests where status_token_hash = private.signup_token_hash(p_token);
  if not found then return jsonb_build_object('found', false); end if;
  loop
    -- A request waiting for correction is the current state, even if an older revision exists.
    exit when v_row.status = 'needs_correction';
    select * into v_next from public.store_signup_requests where parent_request_id = v_row.id order by submitted_at desc limit 1;
    exit when not found or v_depth >= 10;
    v_row := v_next;
    v_depth := v_depth + 1;
  end loop;
  return jsonb_build_object('found', true, 'name', v_row.data ->> 'name', 'status', v_row.status,
    'submitted_at', v_row.submitted_at, 'reviewed_at', v_row.reviewed_at, 'revision', v_depth > 0,
    'reason', case when v_row.status in ('needs_correction', 'rejected') then v_row.reason end);
end; $$;

-- Same answer as before, plus, for a usable correction link, the reason and the previous data. Identity documents,
-- e-mails and the Pix key are left out: whoever opens the link types them again, so a link sent to a wrong
-- address never reveals them.
create or replace function public.store_signup_invite_status(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object('valid', i.used_at is null and i.revoked_at is null and i.expires_at > now(),
      'used', i.used_at is not null, 'label', i.label)
      || case when i.parent_request_id is not null and i.used_at is null and i.revoked_at is null and i.expires_at > now() then coalesce((
        select jsonb_build_object('correction', true, 'reason', r.reason, 'prefill', r.data - 'cnpj_card_object_path' - 'slug' - 'owner_cpf' - 'responsible_cpf'
          - 'responsible_email' - 'email' - 'payout_pix_key' - 'payout_pix_key_type')
        from public.store_signup_requests r where r.id = i.parent_request_id and r.status = 'needs_correction'), '{}'::jsonb)
      else '{}'::jsonb end
    from public.store_signup_invites i where i.token_hash = private.signup_token_hash(p_token)
  ), jsonb_build_object('valid', false, 'used', false));
$$;

revoke all on function public.attach_store_signup_status_token(uuid, text) from public, anon, authenticated;
grant execute on function public.attach_store_signup_status_token(uuid, text) to service_role;
revoke all on function public.store_signup_public_status(text) from public;
grant execute on function public.store_signup_public_status(text) to anon, authenticated;
revoke all on function public.store_signup_invite_status(text) from public;
grant execute on function public.store_signup_invite_status(text) to anon, authenticated;
