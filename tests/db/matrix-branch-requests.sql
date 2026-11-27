-- requires: store-network-overview.sql

update public.stores set segment='otica',payout_method='pix',payout_destination='qa-matrix@example.invalid',payout_pix_key_type='EMAIL'
where id=current_setting('qa.net.root')::uuid;

select set_config('qa.net.branch_payload',jsonb_build_object('name','QA Filial Matriz','person_type','pj','cnpj','11222333000181',
  'legal_name','Empresa Filial QA Ltda','segment','otica','responsible_name','Responsável QA','responsible_cpf','52998224725',
  'responsible_phone','11999990000','responsible_email','fake@example.invalid','phone','1133330000','email','branch-qa@example.invalid',
  'postal_code','01001000','address_line','Rua QA','address_number','10','neighborhood','Centro','city','Sao Paulo','state','SP',
  'payout_pix_key','forged@example.invalid','payout_pix_key_type','EMAIL','parent_store_id',current_setting('qa.net.other'),
  'matrix_parent_store_id',current_setting('qa.net.other'))::text,true);

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.local'),'role','authenticated','aal','aal2')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.net.branch'))::text,true);
set local role authenticated;
do $$
begin
  if public.matrix_branch_payout_preview() is not null then raise exception 'branch saw the matrix Pix hint'; end if;
  begin
    perform public.submit_matrix_branch_signup(current_setting('qa.net.branch_payload')::jsonb);
    raise exception 'local branch submitted a matrix branch';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.owner'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
begin
  if public.matrix_branch_payout_preview() is not null then raise exception 'the designated owner is operating in a branch'; end if;
end;
$$;
reset role;

select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.net.root'))::text,true);
set local role authenticated;
do $$
declare v_source jsonb:=public.matrix_branch_payout_preview(); v_request uuid;
begin
  if v_source->>'matrix_name' is distinct from 'QA Optical Matrix' or v_source->>'pix_mask' is distinct from '••••alid'
    or v_source->>'pix_type' is distinct from 'EMAIL' or v_source::text like '%qa-matrix@example.invalid%' then
    raise exception 'matrix could not confirm the masked Pix: %',v_source;
  end if;
  v_request:=public.submit_matrix_branch_signup(current_setting('qa.net.branch_payload')::jsonb);
  perform set_config('qa.net.matrix_branch_request',v_request::text,true);
  begin
    perform public.matrix_branch_payout_preview(v_request);
    raise exception 'store used the operator-only request view';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.submit_matrix_branch_signup(current_setting('qa.net.branch_payload')::jsonb);
    raise exception 'duplicate matrix branch';
  exception when invalid_parameter_value then
    if sqlerrm<>'already submitted' then raise; end if;
  end;
  perform set_config('qa.net.independent_request',public.submit_unit_signup(current_setting('qa.net.branch_payload')::jsonb ||
    jsonb_build_object('name','QA Independent Unit','cnpj','11444777000161','address_number','12'))::text,true);
end;
$$;
reset role;

do $$
declare v_request public.store_signup_requests;
begin
  select * into v_request from public.store_signup_requests where id=current_setting('qa.net.matrix_branch_request')::uuid;
  if v_request.matrix_parent_store_id is distinct from current_setting('qa.net.root')::uuid
    or v_request.owner_user_id is distinct from current_setting('qa.net.owner')::uuid or v_request.origin is distinct from 'unit'
    or v_request.store_id is not null or v_request.invite_id is not null
    or v_request.data ?| array['parent_store_id','matrix_parent_store_id','payout_pix_key','payout_pix_key_type']
    or v_request.data->>'responsible_email' is distinct from current_setting('qa.net.owner')||'@example.invalid' then
    raise exception 'matrix request contains forged references or payout details';
  end if;
  if exists(select 1 from public.stores where name='QA Filial Matriz') then raise exception 'pending request created a branch'; end if;
end;
$$;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.operator'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
select public.set_store_network_admin(current_setting('qa.net.root')::uuid,null);
do $$
declare v_request uuid:=current_setting('qa.net.matrix_branch_request')::uuid;
begin
  if public.matrix_branch_payout_preview(v_request)->>'pix_mask' is not null then raise exception 'revoked owner looked eligible'; end if;
  begin
    perform public.approve_store_signup(v_request,'qa-matrix-branch');
    raise exception 'branch approved after the matrix authorization was revoked';
  exception when insufficient_privilege then
    if sqlerrm<>'matrix branch administrator required' then raise; end if;
  end;
end;
$$;
select public.set_store_network_admin(current_setting('qa.net.root')::uuid,current_setting('qa.net.owner')::uuid);
reset role;

-- Simulate that the active destination already changed through the separate Pix workflow before approval.
update public.stores set payout_destination='qa-matrix-rotated@example.test' where id=current_setting('qa.net.root')::uuid;
set local role authenticated;
do $$
declare v_request uuid:=current_setting('qa.net.matrix_branch_request')::uuid;
begin
  if public.matrix_branch_payout_preview(v_request)->>'pix_mask' is distinct from '••••test' then
    raise exception 'operator did not get the current masked Pix';
  end if;
  perform set_config('qa.net.matrix_branch_created',public.approve_store_signup(v_request,'qa-matrix-branch')::text,true);
  perform set_config('qa.net.independent_created',public.approve_store_signup(current_setting('qa.net.independent_request')::uuid,'qa-independent-unit')::text,true);
end;
$$;
reset role;

do $$
declare v_branch uuid:=current_setting('qa.net.matrix_branch_created')::uuid; v_matrix uuid:=current_setting('qa.net.root')::uuid;
  v_request uuid:=current_setting('qa.net.matrix_branch_request')::uuid; v_revision uuid;
begin
  if not exists(select 1 from public.stores where id=v_branch and parent_store_id=v_matrix
    and payout_method='pix' and payout_destination='qa-matrix-rotated@example.test' and payout_pix_key_type='EMAIL'
    and cnpj='11222333000181' and address_number='10') then raise exception 'approval missed the current account or preserved wrong branch data'; end if;
  if not exists(select 1 from public.store_branch_access where store_id=v_branch and user_id=current_setting('qa.net.owner')::uuid and role='store_admin')
    or exists(select 1 from public.user_memberships where store_id=v_branch) then raise exception 'approval failed to reuse the owner login'; end if;
  if exists(select 1 from public.stores where id=current_setting('qa.net.independent_created')::uuid and parent_store_id is not null) then
    raise exception 'normal unit approval acquired a matrix link';
  end if;
  if not exists(select 1 from public.audit_events where store_id=v_matrix and event_type='store.matrix_branch_requested'
    and details->>'request_id'=v_request::text)
    or not exists(select 1 from public.audit_events where store_id=v_branch and event_type='store.matrix_branch_linked'
    and details->>'parent_store_id'=v_matrix::text) then raise exception 'submission or approval audit missing'; end if;
  insert into public.store_signup_requests(data,origin,parent_request_id)
  select data,'revision',id from public.store_signup_requests where id=v_request returning id into v_revision;
  if (select matrix_parent_store_id from public.store_signup_requests where id=v_revision) is distinct from v_matrix then
    raise exception 'legacy revision trigger lost the matrix link';
  end if;
  if has_function_privilege('anon','public.matrix_branch_payout_preview(uuid)','EXECUTE')
    or has_function_privilege('anon','public.submit_matrix_branch_signup(jsonb)','EXECUTE') then
    raise exception 'anonymous can open the matrix-only RPCs';
  end if;
end;
$$;
