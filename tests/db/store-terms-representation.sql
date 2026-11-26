do $$
declare
  v_store uuid:=gen_random_uuid();
  v_owner uuid:=gen_random_uuid();
  v_admin uuid:=gen_random_uuid();
  v_claims jsonb;
  v_upload jsonb;
  v_proof uuid;
  v_path text;
begin
  insert into auth.users(id,email) values(v_owner,v_owner||'@example.invalid'),(v_admin,v_admin||'@example.invalid');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  values(gen_random_uuid(),v_admin,'verified','totp',now(),now());
  insert into public.stores(id,name,slug) values(v_store,'Loja QA','terms-proof-qa-'||v_store);
  insert into public.store_terms_pilot(store_id,enabled) values(v_store,true);
  insert into public.user_memberships(user_id,store_id,role) values(v_owner,v_store,'store_admin');
  insert into public.user_memberships(user_id,role,operator_role) values(v_admin,'operator','admin');
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_owner)::text,true);
  set local role authenticated;
  v_upload:=public.reserve_store_terms_representation('contrato_social','pdf');
  v_proof:=(v_upload->>'id')::uuid; v_path:=v_upload->>'path';
  if v_proof is null or v_path is distinct from v_store||'/'||v_proof||'.pdf' then raise exception 'wrong unit proof path'; end if;
  begin
    perform public.submit_store_terms_representation(v_proof);
    raise exception 'an absent object was submitted';
  exception when object_not_in_prerequisite_state then null; end;
  reset role;
  insert into storage.objects(bucket_id,name) values('store-terms-representation',v_path);
  set local role authenticated;
  perform public.submit_store_terms_representation(v_proof);
  if public.access_store_terms_representation(v_proof) is not null then raise exception 'the owner could use the operator download endpoint'; end if;
  v_claims:=jsonb_build_object('role','authenticated','aal','aal2','sub',v_admin,
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))));
  perform set_config('request.jwt.claims',v_claims::text,true);
  begin
    perform public.review_store_terms_representation(v_proof,true,null);
    raise exception 'review succeeded before the document was accessed';
  exception when object_not_in_prerequisite_state then null; end;
  if public.access_store_terms_representation(v_proof) is distinct from v_path then raise exception 'admin could not access the file'; end if;
  perform public.review_store_terms_representation(v_proof,true,null);
  reset role;
  if not exists(select 1 from public.store_terms_representation where id=v_proof and status='approved' and reviewed_by=v_admin) then
    raise exception 'approved representation evidence was not retained';
  end if;
end;
$$;
