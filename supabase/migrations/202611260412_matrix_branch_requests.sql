alter table public.store_signup_requests
  add column matrix_parent_store_id uuid references public.stores(id),
  add constraint store_signup_requests_matrix_parent_check check (matrix_parent_store_id is null or origin='unit');

create or replace function private.keep_unit_request_origin()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_parent public.store_signup_requests;
begin
  select * into v_parent from public.store_signup_requests where id=new.parent_request_id;
  if found and v_parent.origin='unit' then
    new.origin:='unit';
    new.owner_user_id:=v_parent.owner_user_id;
    new.invite_id:=null;
    new.matrix_parent_store_id:=v_parent.matrix_parent_store_id;
  end if;
  return new;
end;
$$;

create function private.matrix_branch_parent_ready(p_store public.stores)
returns boolean language sql immutable set search_path='' as $$
  select coalesce(p_store.active and p_store.parent_store_id is null and p_store.segment='otica'
    and p_store.payout_method='pix' and nullif(btrim(p_store.payout_destination),'') is not null
    and p_store.payout_pix_key_type in ('CPF','CNPJ','EMAIL','PHONE','RANDOM'),false);
$$;

-- During submission and approval, take the same store lock order as changes to the network administrator.
create function private.lock_matrix_branch_parent(p_matrix uuid,p_owner uuid)
returns void language plpgsql set search_path='' as $$
declare v_matrix public.stores;
begin
  select * into v_matrix from public.stores where id=p_matrix for share;
  if not found or not private.matrix_branch_parent_ready(v_matrix) then
    raise exception 'matrix branch payout unavailable' using errcode='22023';
  end if;
  perform 1 from private.store_network_admins n join public.user_memberships m on m.user_id=n.user_id and m.store_id=n.store_id
  where n.store_id=p_matrix and n.user_id=p_owner and m.active and m.role='store_admin' for share of n,m;
  if not found then raise exception 'matrix branch administrator required' using errcode='42501'; end if;
end;
$$;

create function public.matrix_branch_payout_preview(p_request_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_matrix uuid; v_owner uuid; v_row public.stores; v_ready boolean;
begin
  if p_request_id is null then
    v_matrix:=(select private.network_root_id());
    if v_matrix is distinct from (select private.current_store_id()) then return null; end if;
  else
    if not (select private.operator_can('admin')) then raise exception 'operator admin required' using errcode='42501'; end if;
    select matrix_parent_store_id,owner_user_id into v_matrix,v_owner from public.store_signup_requests where id=p_request_id;
  end if;
  select * into v_row from public.stores where id=v_matrix;
  if not found then return null; end if;
  v_ready:=private.matrix_branch_parent_ready(v_row) and (p_request_id is null or exists(
    select 1 from private.store_network_admins n join public.user_memberships m on m.user_id=n.user_id and m.store_id=n.store_id
    where n.store_id=v_matrix and n.user_id=v_owner and m.active and m.role='store_admin'
  ));
  return jsonb_build_object('matrix_name',v_row.name,'pix_mask',case when v_ready then
    '••••'||case when length(v_row.payout_destination)>4 then right(v_row.payout_destination,4) else '' end end,
    'pix_type',case when v_ready then v_row.payout_pix_key_type end);
end;
$$;

create function public.submit_matrix_branch_signup(p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=(select auth.uid()); v_matrix uuid:=(select private.network_root_id()); v_request uuid;
begin
  if v_matrix is null or v_matrix is distinct from (select private.current_store_id()) then
    raise exception 'matrix branch administrator required' using errcode='42501';
  end if;
  perform private.lock_matrix_branch_parent(v_matrix,v_owner);
  v_request:=public.submit_unit_signup(p_data-array['payout_pix_key','payout_pix_key_type','parent_store_id','matrix_parent_store_id']);
  update public.store_signup_requests set matrix_parent_store_id=v_matrix where id=v_request;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_matrix,v_owner,'store.matrix_branch_requested',jsonb_build_object('request_id',v_request));
  return v_request;
end;
$$;

create function private.apply_matrix_branch_signup()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.status='pending' and new.status='approved' then
    perform private.lock_matrix_branch_parent(new.matrix_parent_store_id,new.owner_user_id);
    -- The existing stores trigger applies and maintains the matrix payout account.
    update public.stores set parent_store_id=new.matrix_parent_store_id where id=new.store_id and parent_store_id is null;
    if not found then raise exception 'new branch unavailable' using errcode='22023'; end if;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(new.store_id,(select auth.uid()),'store.matrix_branch_linked',
      jsonb_build_object('request_id',new.id,'parent_store_id',new.matrix_parent_store_id));
  end if;
  return new;
end;
$$;

create trigger apply_matrix_branch_signup before update of status on public.store_signup_requests
  for each row when (new.matrix_parent_store_id is not null) execute function private.apply_matrix_branch_signup();

revoke all on function private.matrix_branch_parent_ready(public.stores),private.lock_matrix_branch_parent(uuid,uuid),
  private.apply_matrix_branch_signup(),public.matrix_branch_payout_preview(uuid),public.submit_matrix_branch_signup(jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.matrix_branch_payout_preview(uuid),public.submit_matrix_branch_signup(jsonb) to authenticated;
