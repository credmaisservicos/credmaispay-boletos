-- requires: store-terms-closure-requests.sql
do $$
declare
  v_request private.store_terms_closure_requests; v_publication uuid; v_operator uuid; v_claims jsonb;
begin
  select * into strict v_request from private.store_terms_closure_requests;
  select id,published_by into strict v_publication,v_operator from public.store_terms_publications where published_at is not null;
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  values(gen_random_uuid(),v_operator,'verified','totp',now(),now());
  v_claims:=jsonb_build_object('role','authenticated','aal','aal2','sub',v_operator,'amr',jsonb_build_array(
    jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now()))-301)));
  perform set_config('request.jwt.claims',v_claims::text,true);
  set local role authenticated;
  begin
    perform public.review_store_terms_closure(v_publication,v_request.store_id);
    raise exception 'stale MFA reviewed a closure request';
  exception when invalid_authorization_specification then null; end;
  perform set_config('request.jwt.claims',jsonb_set(v_claims,'{amr,0,timestamp}',to_jsonb(floor(extract(epoch from now()))))::text,true);
  begin
    perform public.review_store_terms_closure(gen_random_uuid(),v_request.store_id);
    raise exception 'the request was accepted from an unrelated publication';
  exception when insufficient_privilege then null; end;
  perform public.review_store_terms_closure(v_publication,v_request.store_id);
  perform public.review_store_terms_closure(v_publication,v_request.store_id);
  if not exists(select 1 from public.store_terms_closure_requests(v_publication) where store_id=v_request.store_id and reviewed_at is not null) then
    raise exception 'the operator list did not show the recorded review';
  end if;
  reset role;
  if not exists(select 1 from public.stores where id=v_request.store_id and active)
    or not exists(select 1 from public.applications where store_id=v_request.store_id and status='in_review')
    or (select count(*) from public.audit_events where store_id=v_request.store_id and actor_id=v_operator
      and event_type='store.terms_closure_reviewed')<>1 then
    raise exception 'the review changed store access, changed an existing operation or repeated the audit';
  end if;
end;
$$;
