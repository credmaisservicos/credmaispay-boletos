-- requires: case-followup.sql
-- Identity capture (single-use token, expiry, proposal binding, store/operator roles, server-only verdict) and OCR page evidence.
-- Runs after case-followup.sql in the same rolled-back transaction (store owner, analyst, store, customer and application fixtures).
reset role;
select set_config('qa.id.other_store', gen_random_uuid()::text, true);
select set_config('qa.id.other_owner', gen_random_uuid()::text, true);
select set_config('qa.id.other_app', gen_random_uuid()::text, true);
select set_config('qa.id.other_customer', gen_random_uuid()::text, true);
select set_config('qa.id.doc', gen_random_uuid()::text, true);
select set_config('qa.id.seller', gen_random_uuid()::text, true);
insert into auth.users(id, email) values (current_setting('qa.id.other_owner')::uuid, 'other-owner-id@example.invalid');
insert into public.stores(id, name, slug) values (current_setting('qa.id.other_store')::uuid, 'Identity Other QA', 'idq-' || current_setting('qa.id.other_store'));
insert into public.user_memberships(user_id, store_id, role) values (current_setting('qa.id.other_owner')::uuid, current_setting('qa.id.other_store')::uuid, 'store_admin');
update public.applications set status = 'submitted' where id = current_setting('qa.case.app')::uuid;
insert into public.application_documents(id, store_id, application_id, document_type, file_name, mime_type, file_size_bytes, object_path, uploaded_by)
values (current_setting('qa.id.doc')::uuid, current_setting('qa.case.store')::uuid, current_setting('qa.case.app')::uuid, 'identity', 'rg.jpg', 'image/jpeg', 1000,
  current_setting('qa.case.store') || '/' || current_setting('qa.case.app') || '/rg-qa.jpg', current_setting('qa.case.owner')::uuid);

-- Another store's owner cannot issue a link for this proposal; neither can anon.
select set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', current_setting('qa.id.other_owner'), 'aal', 'aal2')::text, true);
set local role authenticated;
do $$ begin
  begin perform public.create_identity_capture(current_setting('qa.case.app')::uuid, repeat('a', 64)); raise exception 'foreign store issued a link'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
do $$ begin
  begin perform public.create_identity_capture(current_setting('qa.case.app')::uuid, repeat('a', 64)); raise exception 'anon issued a link'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- A seller cannot issue identity links for another seller's proposal in a store configured as own-only.
insert into auth.users(id, email) values (current_setting('qa.id.seller')::uuid, 'identity-seller@example.invalid');
insert into public.user_memberships(user_id, store_id, role, staff_profile)
values (current_setting('qa.id.seller')::uuid, current_setting('qa.case.store')::uuid, 'store_staff', 'vendedor');
update public.stores set staff_sees_own_only = true where id = current_setting('qa.case.store')::uuid;
select set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', current_setting('qa.id.seller'), 'aal', 'aal2')::text, true);
select set_config('request.headers', jsonb_build_object('x-active-store', current_setting('qa.case.store'))::text, true);
set local role authenticated;
do $$ begin
  begin perform public.create_identity_capture(current_setting('qa.case.app')::uuid, repeat('c', 64)); raise exception 'seller issued a link for a colleague proposal'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- The public identity upload budget is atomic and limited to ten requests per IP per hour.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
do $$ declare i integer; result text; begin
  for i in 1..10 loop
    result := public.consume_customer_login_origin(repeat('9', 64), 'identity_capture');
    if result <> 'ok' then raise exception 'identity request % unexpectedly limited: %', i, result; end if;
  end loop;
  if public.consume_customer_login_origin(repeat('9', 64), 'identity_capture') <> 'too_many' then raise exception 'identity origin limit not enforced'; end if;
end $$;
reset role;

-- The owner of the proposal's store issues a link; a second link replaces the first (only one live capture).
select set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', current_setting('qa.case.owner'), 'aal', 'aal2')::text, true);
set local role authenticated;
do $$ begin
  perform public.create_identity_capture(current_setting('qa.case.app')::uuid, repeat('a', 64));
  perform public.create_identity_capture(current_setting('qa.case.app')::uuid, repeat('b', 64));
  begin perform public.create_identity_capture(current_setting('qa.case.app')::uuid, 'curto'); raise exception 'bad hash accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.create_identity_capture(gen_random_uuid(), repeat('c', 64)); raise exception 'unknown application accepted'; exception when no_data_found then null; end;
  -- The store cannot read identity evidence; the browser cannot write a verdict.
  if exists (select 1 from public.application_identity_checks) or exists (select 1 from public.application_document_pages) then raise exception 'store read identity evidence'; end if;
  begin perform public.finish_identity_capture(gen_random_uuid(), 'verified', '{}'::jsonb, 'x'); raise exception 'browser wrote a verdict'; exception when insufficient_privilege then null; end;
  begin perform public.claim_identity_capture(repeat('b', 64), true); raise exception 'browser claimed a capture'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  if (select status from public.application_identity_checks where token_hash = repeat('a', 64)) <> 'expired' then raise exception 'previous link still live'; end if;
  if (select count(*) from public.application_identity_checks where application_id = current_setting('qa.case.app')::uuid and status = 'pending') <> 1 then raise exception 'expected one live capture'; end if;
  if not exists (select 1 from public.audit_events where application_id = current_setting('qa.case.app')::uuid and event_type = 'identity.capture_created') then raise exception 'link creation not audited'; end if;
end $$;

-- Server side (service role): consent required, single use, expired and forged tokens refused, verdict recorded once.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
do $$ declare c jsonb; begin
  if public.identity_capture_info(repeat('b', 64)) ->> 'state' <> 'open' then raise exception 'live link should be open'; end if;
  if public.identity_capture_info(repeat('a', 64)) ->> 'state' <> 'closed' then raise exception 'replaced link should be closed'; end if;
  if public.identity_capture_info(repeat('f', 64)) is not null then raise exception 'forged token answered'; end if;
  if public.claim_identity_capture(repeat('f', 64), true, 160000) ->> 'error' <> 'closed' then raise exception 'forged token claimed'; end if;
  if public.claim_identity_capture(repeat('a', 64), true, 160000) ->> 'error' <> 'closed' then raise exception 'replaced token claimed'; end if;
  if public.claim_identity_capture(repeat('b', 64), false) ->> 'error' <> 'consent_required' then raise exception 'claimed without consent'; end if;
  c := public.claim_identity_capture(repeat('b', 64), true, 160000);
  if c ->> 'application_id' <> current_setting('qa.case.app') or c ->> 'document_id' <> current_setting('qa.id.doc') then raise exception 'claim not bound to the proposal document: %', c; end if;
  if public.claim_identity_capture(repeat('b', 64), true, 160000) ->> 'error' <> 'closed' then raise exception 'token reused while processing'; end if;
  begin perform public.finish_identity_capture((c ->> 'id')::uuid, (c ->> 'attempts')::integer, 'approved', '{}'::jsonb, 'x'); raise exception 'invalid status accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.finish_identity_capture((c ->> 'id')::uuid, (c ->> 'attempts')::integer, 'verified', '{}'::jsonb, null); raise exception 'verified without provider ref'; exception when check_violation then null; end;
  perform public.finish_identity_capture((c ->> 'id')::uuid, (c ->> 'attempts')::integer, 'inconclusive', '{"overall":"inconclusive"}'::jsonb, 'yunet+sface');
  begin perform public.finish_identity_capture((c ->> 'id')::uuid, (c ->> 'attempts')::integer, 'verified', '{}'::jsonb, 'yunet+sface'); raise exception 'verdict rewritten'; exception when object_not_in_prerequisite_state then null; end;
  if public.claim_identity_capture(repeat('b', 64), true, 160000) ->> 'error' <> 'closed' then raise exception 'finished token reused'; end if;
end $$;
reset role;
do $$ begin
  if not exists (select 1 from public.audit_events where application_id = current_setting('qa.case.app')::uuid and event_type = 'identity.checked') then raise exception 'verdict not audited'; end if;
  if (select consent_at from public.application_identity_checks where token_hash = repeat('b', 64)) is null then raise exception 'consent not recorded'; end if;
end $$;

-- Expired link: refused and marked expired. Transient failure releases the same link up to three attempts.
insert into public.application_identity_checks(application_id, store_id, provider, status, token_hash, expires_at)
values (current_setting('qa.case.app')::uuid, current_setting('qa.case.store')::uuid, 'vision-local', 'pending', repeat('d', 64), now() - interval '1 minute');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
do $$ declare c jsonb; i integer; begin
  if public.claim_identity_capture(repeat('d', 64), true, 160000) ->> 'error' <> 'closed' then raise exception 'expired token claimed'; end if;
  if (select status from public.application_identity_checks where token_hash = repeat('d', 64)) <> 'expired' then raise exception 'expired not marked'; end if;
end $$;
reset role;
update public.application_identity_checks set status = 'expired', finished_at = now() where status = 'pending';
insert into public.application_identity_checks(application_id, store_id, provider, status, token_hash, expires_at)
values (current_setting('qa.case.app')::uuid, current_setting('qa.case.store')::uuid, 'vision-local', 'pending', repeat('e', 64), now() + interval '10 minutes');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
do $$ declare c jsonb; i integer; begin
  for i in 1..3 loop
    c := public.claim_identity_capture(repeat('e', 64), true, 160000);
    if c ->> 'id' is null then raise exception 'attempt % refused: %', i, c; end if;
    perform public.release_identity_capture((c ->> 'id')::uuid, (c ->> 'attempts')::integer);
  end loop;
  if (select status from public.application_identity_checks where token_hash = repeat('e', 64)) <> 'inconclusive' then raise exception 'attempts not capped'; end if;
  if public.claim_identity_capture(repeat('e', 64), true, 160000) ->> 'error' <> 'closed' then raise exception 'capped token claimed'; end if;
end $$;
reset role;

-- A stale worker cannot complete or release the claim recovered by a later attempt.
insert into public.application_identity_checks(application_id, store_id, provider, status, token_hash, expires_at)
values (current_setting('qa.case.app')::uuid, current_setting('qa.case.store')::uuid, 'vision-local', 'pending', repeat('g', 64), now() + interval '10 minutes');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
do $$ declare first_claim jsonb; retry_claim jsonb; denied boolean := false; begin
  first_claim := public.claim_identity_capture(repeat('g', 64), true, 160000);
  update public.application_identity_checks set lease_expires_at = now() - interval '1 second' where id = (first_claim ->> 'id')::uuid;
  if public.identity_capture_info(repeat('g', 64)) ->> 'state' <> 'open' then raise exception 'expired processing lease was not retryable'; end if;
  retry_claim := public.claim_identity_capture(repeat('g', 64), true, 160000);
  if (retry_claim ->> 'attempts')::integer <> 2 then raise exception 'stale capture was not reclaimed'; end if;
  begin
    perform public.finish_identity_capture((first_claim ->> 'id')::uuid, (first_claim ->> 'attempts')::integer, 'verified', '{}'::jsonb, 'old-worker');
  exception when object_not_in_prerequisite_state then denied := true;
  end;
  if not denied then raise exception 'stale worker finalized a newer attempt'; end if;
  perform public.release_identity_capture((first_claim ->> 'id')::uuid, (first_claim ->> 'attempts')::integer);
  if (select status from public.application_identity_checks where id = (retry_claim ->> 'id')::uuid) <> 'processing' then raise exception 'stale release reset the new claim'; end if;
  perform public.finish_identity_capture((retry_claim ->> 'id')::uuid, (retry_claim ->> 'attempts')::integer, 'verified', '{}'::jsonb, 'new-worker');
end $$;
reset role;

-- Confirmed infrastructure failure on the final attempt permits a fresh lease without reusing its generation.
insert into public.application_identity_checks(application_id, store_id, provider, status, token_hash, expires_at, attempts)
values (current_setting('qa.case.app')::uuid, current_setting('qa.case.store')::uuid, 'vision-local', 'pending', repeat('8', 64), now() + interval '10 minutes', 2);
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
do $$ declare first_claim jsonb; retry_claim jsonb; v_id uuid; begin
  first_claim := public.claim_identity_capture(repeat('8', 64), true, 160000);
  v_id := (first_claim ->> 'id')::uuid;
  perform public.release_identity_capture(v_id, (first_claim ->> 'attempts')::integer, true);
  if public.identity_capture_info(repeat('8', 64)) ->> 'state' is distinct from 'open' then raise exception 'outage consumed the final attempt'; end if;
  retry_claim := public.claim_identity_capture(repeat('8', 64), true, 160000);
  if (retry_claim ->> 'attempts')::integer <= (first_claim ->> 'attempts')::integer then raise exception 'stale lease generation reused'; end if;
  perform public.release_identity_capture(v_id, (first_claim ->> 'attempts')::integer, true);
  if not exists (select 1 from public.application_identity_checks where id = v_id and attempts = 3 and unavailable_attempts = 1 and status = 'processing') then
    raise exception 'stale refund changed current claim';
  end if;
  perform public.finish_identity_capture(v_id, (retry_claim ->> 'attempts')::integer, 'inconclusive', '{}'::jsonb, 'vision-local');
end $$;
reset role;

-- Operators (credit) read the evidence; page evidence is operator-only and written by the server.
insert into public.application_document_pages(document_id, page, application_id, store_id, source, engine, chars, confidence_bp, text_sha256)
values (current_setting('qa.id.doc')::uuid, 1, current_setting('qa.case.app')::uuid, current_setting('qa.case.store')::uuid, 'ocr', 'rapidocr', 120, 9100, repeat('0', 64));
select set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', current_setting('qa.case.analyst'), 'aal', 'aal2')::text, true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.application_document_pages) <> 1 then raise exception 'operator cannot read page evidence'; end if;
  if not exists (select 1 from public.application_identity_checks where status = 'inconclusive') then raise exception 'operator cannot read identity checks'; end if;
  begin insert into public.application_document_pages(document_id, page, application_id, store_id, source, engine, chars, text_sha256) values (current_setting('qa.id.doc')::uuid, 2, current_setting('qa.case.app')::uuid, current_setting('qa.case.store')::uuid, 'ocr', 'x', 1, repeat('0', 64)); raise exception 'operator wrote page evidence'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  begin insert into public.application_document_pages(document_id, page, application_id, store_id, source, engine, chars, text_sha256) values (current_setting('qa.id.doc')::uuid, 3, current_setting('qa.id.other_app')::uuid, current_setting('qa.id.other_store')::uuid, 'ocr', 'x', 1, repeat('0', 64)); raise exception 'page evidence crossed stores'; exception when foreign_key_violation then null; end;
end $$;

-- A health run recovers stale identity leases: retry while attempts remain, then close terminal claims.
insert into public.application_identity_checks(application_id, store_id, provider, status, token_hash, expires_at, attempts, lease_expires_at)
values (current_setting('qa.case.app')::uuid, current_setting('qa.case.store')::uuid, 'vision-local', 'processing', repeat('h', 64), now() + interval '10 minutes', 1, now() - interval '1 second');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
do $$ declare r jsonb; v_id uuid; begin
  select id into v_id from public.application_identity_checks where token_hash = repeat('h', 64);
  r := public.cleanup_stale_identity_captures(200);
  if r ->> 'retryable' <> '1' or (select status from public.application_identity_checks where id = v_id) <> 'pending' then raise exception 'retryable lease was not recovered'; end if;
  update public.application_identity_checks set status = 'processing', attempts = 3, lease_expires_at = now() - interval '1 second' where id = v_id;
  r := public.cleanup_stale_identity_captures(200);
  if r ->> 'inconclusive' <> '1' or (select status from public.application_identity_checks where id = v_id) <> 'inconclusive' then raise exception 'attempt limit did not close stale lease'; end if;
  update public.application_identity_checks set status = 'processing', attempts = 1, expires_at = now() - interval '1 second', lease_expires_at = now() - interval '1 second' where id = v_id;
  r := public.cleanup_stale_identity_captures(200);
  if r ->> 'expired' <> '1' or (select status from public.application_identity_checks where id = v_id) <> 'expired' then raise exception 'expired lease was not closed'; end if;
end $$;
reset role;
