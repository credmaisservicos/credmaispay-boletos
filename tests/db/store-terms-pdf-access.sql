-- requires: store-terms-evidence.sql
do $$
declare
  v_acceptance public.store_terms_acceptances;
  v_other uuid:=gen_random_uuid();
  v_pdf jsonb;
begin
  select * into strict v_acceptance from public.store_terms_acceptances where rendered_body='Texto aceito QA';
  insert into auth.users(id,email) values(v_other,v_other||'@example.invalid');
  insert into public.user_memberships(user_id,store_id,role) values(v_other,v_acceptance.store_id,'store_staff');
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_other)::text,true);
  perform set_config('request.headers','{}',true);
  set local role authenticated;
  if public.store_terms_evidence_for_pdf(v_acceptance.id) is not null then raise exception 'staff got the legal evidence'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_acceptance.accepted_by)::text,true);
  v_pdf:=public.store_terms_evidence_for_pdf(v_acceptance.id);
  if v_pdf->>'rendered_sha256' is distinct from v_acceptance.rendered_sha256
    or v_pdf->>'commercial_annex_sha256' is distinct from v_acceptance.commercial_annex_sha256 then
    raise exception 'PDF evidence does not contain the signed document hashes';
  end if;
  reset role;
  if (select count(*) from public.audit_events where store_id=v_acceptance.store_id and event_type='store.terms_pdf_accessed')<>1 then
    raise exception 'the event did not identify one authorized download';
  end if;
end;
$$;
