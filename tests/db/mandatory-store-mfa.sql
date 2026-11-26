do $$
declare
  v_owner uuid:=gen_random_uuid();
  v_linked_owner uuid:=gen_random_uuid();
  v_staff uuid:=gen_random_uuid();
  v_store uuid:=gen_random_uuid();
  v_other_store uuid:=gen_random_uuid();
begin
  insert into auth.users(id,email) values
    (v_owner,v_owner||'@example.invalid'),(v_linked_owner,v_linked_owner||'@example.invalid'),(v_staff,v_staff||'@example.invalid');
  insert into public.stores(id,slug,name) values
    (v_store,'mfa-qa-'||v_store,'Loja QA'),(v_other_store,'mfa-qa-'||v_other_store,'Filial QA');
  insert into public.user_memberships(user_id,store_id,role) values
    (v_owner,v_store,'store_admin'),(v_linked_owner,v_store,'store_staff'),(v_staff,v_store,'store_staff');
  insert into public.store_branch_access(user_id,store_id,role) values(v_linked_owner,v_other_store,'store_admin');

  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal1','sub',v_owner)::text,true);
  set local role authenticated;
  if not exists(select 1 from public.user_memberships where user_id=v_owner) then
    raise exception 'the owner must be able to find their own enrollment role';
  end if;
  if not public.store_owner_mfa_required() or exists(select 1 from public.stores where id=v_store) then
    raise exception 'the owner could access the store before confirming a second factor';
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_owner)::text,true);
  if public.store_owner_mfa_required() or not exists(select 1 from public.stores where id=v_store) then
    raise exception 'the verified owner could not access their unit';
  end if;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal1','sub',v_staff)::text,true);
  if public.store_owner_mfa_required() or not exists(select 1 from public.stores where id=v_store) then
    raise exception 'ordinary staff cannot be required to enroll';
  end if;
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_other_store)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal1','sub',v_linked_owner)::text,true);
  if not public.store_owner_mfa_required() or exists(select 1 from public.stores where id=v_other_store) then
    raise exception 'branch responsibility bypassed MFA';
  end if;
  reset role;
end;
$$;
