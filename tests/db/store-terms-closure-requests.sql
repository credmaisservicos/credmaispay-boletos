-- requires: store-terms-signing.sql
do $$
declare
  v_a public.store_terms_acceptances; v_staff uuid; v_other uuid:=gen_random_uuid();
  v_admin uuid:=gen_random_uuid(); v_publication uuid:=gen_random_uuid();
begin
  select * into strict v_a from public.store_terms_acceptances where rendered_body='Texto apresentado QA';
  select user_id into strict v_staff from public.user_memberships where store_id=v_a.store_id and role='store_staff';
  insert into auth.users(id,email) values(v_admin,v_admin||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_admin,'operator','admin');
  insert into public.store_terms_publications(id,version,effective_on,documents,proposed_by,published_by,published_at)
  values(v_publication,v_a.document_version,current_date,'[]',v_other,v_admin,now());
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_staff)::text,true);
  set local role authenticated;
  if public.store_terms_closure_context() is not null then raise exception 'staff can read the request context'; end if;
  begin
    perform public.request_store_terms_closure(v_a.id);
    raise exception 'staff requested closure';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_a.accepted_by)::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_other)::text,true);
  begin
    perform public.request_store_terms_closure(v_a.id);
    raise exception 'forged active unit requested closure';
  exception when insufficient_privilege then null; end;
  perform set_config('request.headers','{}',true);
  if not public.request_store_terms_closure(v_a.id) then raise exception 'the representative could not request closure'; end if;
  if not public.request_store_terms_closure(v_a.id) or public.store_terms_closure_context()->>'requested_at' is null then
    raise exception 'the representative could not request closure idempotently';
  end if;
  if exists(select 1 from public.store_terms_closure_requests(v_publication)) then raise exception 'store read operator list'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_admin)::text,true);
  if not exists(select 1 from public.store_terms_closure_requests(v_publication) where store_id=v_a.store_id) then
    raise exception 'operator cannot read the closure request';
  end if;
  reset role;
  if (select count(*) from public.audit_events where store_id=v_a.store_id and event_type='store.terms_closure_requested')<>1
    or not exists(select 1 from public.stores where id=v_a.store_id and active)
    or not exists(select 1 from public.applications where store_id=v_a.store_id and status='in_review') then
    raise exception 'the request was duplicated or changed in-flight operations';
  end if;
end;
$$;
