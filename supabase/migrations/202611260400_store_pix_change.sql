create table private.store_pix_changes (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  requested_by uuid not null references auth.users(id),
  requested_at timestamptz not null default now(),
  pix_key_type text not null check(pix_key_type in ('CPF','CNPJ','EMAIL','PHONE','RANDOM')),
  pix_key text not null check(length(pix_key) between 1 and 140),
  previous_mask text,
  store_snapshot_sha256 text not null check(store_snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  checked_at timestamptz,
  approval_id uuid unique references private.dual_approvals(id),
  contested_at timestamptz,
  activated_at timestamptz,
  check(activated_at is null or (approval_id is not null and contested_at is null))
);
create unique index store_pix_change_unresolved on private.store_pix_changes(store_id)
  where activated_at is null and contested_at is null;
alter table private.store_pix_changes enable row level security;
revoke all on private.store_pix_changes from public,anon,authenticated,service_role;

create table private.store_pix_change_notices (
  request_id uuid not null references private.store_pix_changes(id),
  channel text not null check(channel in ('email','whatsapp')),
  recipient text not null,
  status text not null default 'pending' check(status in ('pending','sending','accepted','failed','unknown')),
  claim_id uuid,
  claimed_at timestamptz,
  accepted_at timestamptz,
  primary key(request_id,channel),
  check((status='sending')=(claim_id is not null and claimed_at is not null)),
  check((status='accepted')=(accepted_at is not null))
);
alter table private.store_pix_change_notices enable row level security;
revoke all on private.store_pix_change_notices from public,anon,authenticated,service_role;

create function private.store_pix_holder_document(p_store public.stores)
returns text language sql immutable set search_path='' as $$
  select case when p_store.person_type='pf' then regexp_replace(p_store.owner_cpf,'[^0-9]','','g')
    when p_store.person_type='pj' then upper(regexp_replace(p_store.cnpj,'[^0-9A-Za-z]','','g')) end;
$$;

create function private.store_pix_change_snapshot(p_store public.stores)
returns text language sql immutable set search_path='' as $$
  select encode(extensions.digest(jsonb_build_array(p_store.parent_store_id,p_store.active,p_store.person_type,
    private.store_pix_holder_document(p_store),p_store.payout_method,p_store.payout_destination,p_store.payout_pix_key_type,
    lower(btrim(p_store.responsible_email)),regexp_replace(p_store.responsible_phone,'[^0-9]','','g'))::text,'sha256'),'hex');
$$;

create function public.request_store_pix_change(p_key_type text,p_key text)
returns text language plpgsql security definer set search_path='' as $$
declare
  v_store public.stores;
  v_document text;
  v_request uuid;
  v_key text:=btrim(p_key);
begin
  if not (select private.is_store_admin()) then raise exception 'store administrator required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  select * into v_store from public.stores where id=(select private.current_store_id()) and parent_store_id is null and active for update;
  if not found then return 'parent_required'; end if;
  if v_store.payout_destination is null then return 'missing_account'; end if;
  if v_key is null or length(v_key) not between 1 and 140 or not coalesce(
    case p_key_type
      when 'CPF' then v_key ~ '^\d{11}$' and private.valid_cpf(v_key)
      when 'CNPJ' then v_key ~ '^[A-Z0-9]{12}[0-9]{2}$' and private.valid_cnpj(v_key)
      when 'EMAIL' then v_key=lower(v_key) and v_key ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
      when 'PHONE' then v_key ~ '^[0-9]{11}$'
      when 'RANDOM' then v_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      else false end,false) then return 'invalid_key'; end if;
  if (v_store.payout_method,v_store.payout_pix_key_type,v_store.payout_destination)=('pix',p_key_type,v_key) then return 'unchanged'; end if;
  v_document:=private.store_pix_holder_document(v_store);
  if not coalesce(case v_store.person_type when 'pf' then private.valid_cpf(v_document)
    when 'pj' then private.valid_cnpj(v_document) else false end,false) then return 'missing_identity'; end if;
  if (p_key_type='CPF' and (v_store.person_type<>'pf' or v_key<>v_document))
    or (p_key_type='CNPJ' and (v_store.person_type<>'pj' or v_key<>v_document)) then return 'owner_mismatch'; end if;
  if not coalesce(btrim(v_store.responsible_email) ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$',false)
    or not coalesce(regexp_replace(v_store.responsible_phone,'[^0-9]','','g') ~ '^[0-9]{10,11}$',false)
    then return 'missing_contacts'; end if;
  insert into private.store_pix_changes(store_id,requested_by,pix_key_type,pix_key,previous_mask,store_snapshot_sha256,checked_at)
  values(v_store.id,(select auth.uid()),p_key_type,v_key,'••••'||right(v_store.payout_destination,4),
    private.store_pix_change_snapshot(v_store),case when p_key_type in ('CPF','CNPJ') then now() end)
  on conflict(store_id) where activated_at is null and contested_at is null do nothing returning id into v_request;
  if v_request is null then return 'pending_exists'; end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store.id,(select auth.uid()),'store.pix_change_requested',jsonb_build_object('request_id',v_request,'pix_key_type',p_key_type));
  return 'requested';
end;
$$;

create function private.store_pix_change_hold_until(p_id uuid)
returns timestamptz language sql stable set search_path='' as $$
  select case when count(*)=2 then max(n.accepted_at)+interval '24 hours' end
  from private.store_pix_change_notices n where n.request_id=p_id and n.status='accepted';
$$;

create function private.store_pix_protected_terms(p_store_id uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(
    select 1 from public.stores s where (s.id=p_store_id or s.parent_store_id=p_store_id) and s.active
      and (exists(select 1 from public.store_terms_pilot p where p.store_id=s.id and p.enabled)
        or exists(select 1 from public.store_terms_acceptances a where a.store_id=s.id))
  );
$$;

create function private.store_pix_change_status(p_change private.store_pix_changes)
returns text language sql stable set search_path='' as $$
  select case
    when p_change.contested_at is not null then 'contested'
    when p_change.activated_at is not null then 'activated'
    when private.store_pix_protected_terms(p_change.store_id) then 'protected_terms'
    when p_change.checked_at is null then 'ownership_pending'
    when p_change.approval_id is null and exists(select 1 from private.dual_approvals q where q.action='store_pix_change'
        and q.object_id=p_change.id and q.approved_at is null and q.invalidated_at is null) then 'awaiting_second'
    when p_change.approval_id is null then 'awaiting_review'
    when private.store_pix_change_hold_until(p_change.id) is null then 'notices_pending'
    when private.store_pix_change_hold_until(p_change.id)>now() then 'contest_period'
    else 'ready'
  end;
$$;

create function public.store_pix_change_status()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('parent_required',s.parent_store_id is not null,'has_account',s.payout_destination is not null,'id',c.id,
    'status',case when c.id is not null then private.store_pix_change_status(c) end,
    'key_type',c.pix_key_type,'requested_mask','••••'||right(c.pix_key,4),
    'hold_until',private.store_pix_change_hold_until(c.id))
  from public.stores s left join lateral (
    select c.* from private.store_pix_changes c where c.store_id=s.id
    order by c.requested_at desc,c.id desc limit 1
  ) c on true
  where s.id=(select private.current_store_id()) and s.active and (select private.is_store_admin());
$$;

create function public.contest_store_pix_change(p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id());
begin
  if not (select private.is_store_admin()) then raise exception 'store administrator required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  update private.store_pix_changes set contested_at=now()
  where id=p_id and store_id=v_store and activated_at is null and contested_at is null;
  if not found then return false; end if;
  update private.dual_approvals set invalidated_at=now() where action='store_pix_change' and object_id=p_id
    and approved_at is null and invalidated_at is null;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,(select auth.uid()),'store.pix_change_contested',jsonb_build_object('request_id',p_id));
  return true;
end;
$$;

create function public.pending_store_pix_changes(p_page integer default 0)
returns table(id uuid,store_id uuid,store_name text,requested_at timestamptz,status text,key_type text,
  previous_mask text,requested_mask text,hold_until timestamptz,requested_by_me boolean,email_status text,whatsapp_status text)
language sql stable security definer set search_path='' as $$
  select c.id,c.store_id,s.name,c.requested_at,private.store_pix_change_status(c),c.pix_key_type,c.previous_mask,'••••'||right(c.pix_key,4),
    private.store_pix_change_hold_until(c.id),exists(select 1 from private.dual_approvals q where q.action='store_pix_change'
      and q.object_id=c.id and q.approved_at is null and q.invalidated_at is null and q.requested_by=(select auth.uid())),
    case when e.status='sending' and e.claimed_at<=now()-interval '5 minutes' then 'unknown' else e.status end,
    case when w.status='sending' and w.claimed_at<=now()-interval '5 minutes' then 'unknown' else w.status end
  from private.store_pix_changes c join public.stores s on s.id=c.store_id
  left join private.store_pix_change_notices e on e.request_id=c.id and e.channel='email'
  left join private.store_pix_change_notices w on w.request_id=c.id and w.channel='whatsapp'
  where c.activated_at is null and c.contested_at is null and (select private.operator_can('finance'))
  order by c.requested_at,c.id limit 41 offset least(greatest(coalesce(p_page,0),0),100000)*40;
$$;

create function public.store_pix_change_review(p_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('status',private.store_pix_change_status(c),'external',c.pix_key_type not in ('CPF','CNPJ'))
  from private.store_pix_changes c where c.id=p_id and c.activated_at is null and c.contested_at is null
    and (select private.operator_can('finance')) and (select private.recent_mfa(300));
$$;

create function public.read_store_pix_change_verification(p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_result jsonb;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select jsonb_build_object('type',c.pix_key_type,'key',c.pix_key,'document',private.store_pix_holder_document(s),
    'proof',c.store_snapshot_sha256) into v_result
  from private.store_pix_changes c join public.stores s on s.id=c.store_id
  where c.id=p_id and c.contested_at is null and c.activated_at is null and c.pix_key_type in ('EMAIL','PHONE','RANDOM')
    and c.store_snapshot_sha256=private.store_pix_change_snapshot(s);
  return v_result;
end;
$$;

create function public.confirm_store_pix_change_verification(p_id uuid,p_proof text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_store public.stores;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select s.* into v_store from public.stores s join private.store_pix_changes c on c.store_id=s.id where c.id=p_id for share of s;
  update private.store_pix_changes set checked_at=now()
  where id=p_id and contested_at is null and activated_at is null and pix_key_type in ('EMAIL','PHONE','RANDOM')
    and store_snapshot_sha256=p_proof and p_proof=private.store_pix_change_snapshot(v_store);
  return found;
end;
$$;

create function public.approve_store_pix_change(p_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare
  v_store public.stores;
  v_change private.store_pix_changes;
  v_pending private.dual_approvals;
  v_actor uuid:=(select auth.uid());
  v_snapshot jsonb;
  v_result text;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  select s.* into v_store from public.stores s join private.store_pix_changes c on c.store_id=s.id where c.id=p_id for update of s;
  select * into v_change from private.store_pix_changes where id=p_id and contested_at is null and activated_at is null for update;
  if not found or v_change.store_snapshot_sha256 is distinct from private.store_pix_change_snapshot(v_store) then return 'changed'; end if;
  if v_change.approval_id is not null then return 'changed'; end if;
  if private.store_pix_protected_terms(v_store.id) then return 'protected_terms'; end if;
  if v_change.checked_at is null or (v_change.pix_key_type not in ('CPF','CNPJ') and v_change.checked_at<now()-interval '5 minutes') then
    return 'ownership_pending';
  end if;
  v_snapshot:=jsonb_build_object('store_snapshot',v_change.store_snapshot_sha256,'pix_key_type',v_change.pix_key_type,
    'pix_key_sha256',encode(extensions.digest(v_change.pix_key,'sha256'),'hex'));
  select * into v_pending from private.dual_approvals where action='store_pix_change' and object_id=p_id
    and approved_at is null and invalidated_at is null for update;
  if not found then
    insert into private.dual_approvals(action,object_id,store_id,amount_cents,snapshot_sha256,requested_by,review_details)
    values('store_pix_change',p_id,v_store.id,0,encode(extensions.digest(v_snapshot::text,'sha256'),'hex'),v_actor,v_snapshot)
    returning * into v_pending;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_store.id,v_actor,'finance.dual_approval_requested',jsonb_build_object('request_id',v_pending.id,'action','store_pix_change','object_id',p_id));
    return 'awaiting_second';
  end if;
  v_result:=private.review_dual_approval('store_pix_change',p_id,v_store.id,0,v_snapshot,v_pending.id);
  if v_result<>'approved' then return v_result; end if;
  update private.store_pix_changes set approval_id=v_pending.id where id=p_id;
  insert into private.store_pix_change_notices(request_id,channel,recipient) values
    (p_id,'email',lower(btrim(v_store.responsible_email))),
    (p_id,'whatsapp',regexp_replace(v_store.responsible_phone,'[^0-9]','','g'));
  return 'notices_pending';
end;
$$;

create function public.activate_store_pix_change(p_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare
  v_store public.stores;
  v_change private.store_pix_changes;
  v_hold_until timestamptz;
  v_store_id uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  select store_id into v_store_id from private.store_pix_changes where id=p_id;
  if not found then return 'changed'; end if;
  -- Follow the FK lock order used by new terms and pilot rows before locking the affected stores.
  lock table public.store_terms_pilot,public.store_terms_acceptances in share mode;
  perform 1 from public.stores where id=v_store_id for update;
  perform 1 from public.stores where parent_store_id=v_store_id order by id for update;
  select * into v_store from public.stores where id=v_store_id;
  select * into v_change from private.store_pix_changes where id=p_id and contested_at is null and activated_at is null
    and approval_id is not null for update;
  if not found or v_change.store_snapshot_sha256 is distinct from private.store_pix_change_snapshot(v_store) then return 'changed'; end if;
  v_hold_until:=private.store_pix_change_hold_until(p_id);
  if v_hold_until is null then return 'notices_pending'; end if;
  if v_hold_until>now() then return 'contest_period'; end if;
  if private.store_pix_protected_terms(v_store.id) then return 'protected_terms'; end if;
  if v_change.checked_at is null or (v_change.pix_key_type not in ('CPF','CNPJ') and v_change.checked_at<now()-interval '5 minutes') then
    return 'ownership_pending';
  end if;
  if exists(select 1 from public.stores s where (s.id=v_store.id or s.parent_store_id=v_store.id) and (
    exists(select 1 from public.store_payouts p where p.store_id=s.id and p.status in ('pending','processing'))
    or exists(select 1 from public.store_payout_batches b where b.store_id=s.id and b.status in ('pending','processing'))
    or exists(select 1 from public.asaas_operations o where o.store_id=s.id and o.kind='transfer' and o.state in ('creating','uncertain'))
  )) then return 'transfer_in_progress'; end if;
  update public.stores set payout_method='pix',payout_destination=v_change.pix_key,payout_pix_key_type=v_change.pix_key_type
  where id=v_store.id;
  update private.store_pix_changes set activated_at=now() where id=p_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store.id,(select auth.uid()),'store.pix_change_activated',jsonb_build_object('request_id',p_id,'approval_id',v_change.approval_id,
    'pix_key_type',v_change.pix_key_type,'hold_until',v_hold_until));
  return 'activated';
end;
$$;

alter function public.set_store_payout_destination(uuid,text,text,text) rename to set_initial_store_payout_destination;
alter function public.set_initial_store_payout_destination(uuid,text,text,text) set schema private;
create function public.set_store_payout_destination(p_store_id uuid,p_method text,p_destination text,p_pix_key_type text default null)
returns void language plpgsql security definer set search_path='' as $$
declare v_store public.stores;
begin
  if not (select private.operator_can('admin')) then raise exception 'administrator required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  select * into strict v_store from public.stores where id=p_store_id for update;
  if v_store.parent_store_id is not null then raise exception 'branch payout is inherited from its parent store' using errcode='22023'; end if;
  if v_store.payout_destination is not null then
    if (v_store.payout_method,v_store.payout_destination,v_store.payout_pix_key_type) is not distinct from
      (p_method,btrim(p_destination),p_pix_key_type) then return; end if;
    raise exception 'request a new Pix destination in the store panel' using errcode='P0D03';
  end if;
  perform private.set_initial_store_payout_destination(p_store_id,p_method,p_destination,p_pix_key_type);
end;
$$;

revoke all on function private.store_pix_holder_document(public.stores),private.store_pix_change_snapshot(public.stores),
  private.store_pix_change_hold_until(uuid),private.store_pix_protected_terms(uuid),
  private.store_pix_change_status(private.store_pix_changes),private.set_initial_store_payout_destination(uuid,text,text,text)
  from public,anon,authenticated,service_role;
revoke all on function public.request_store_pix_change(text,text),public.store_pix_change_status(),public.contest_store_pix_change(uuid),
  public.pending_store_pix_changes(integer),public.store_pix_change_review(uuid),public.approve_store_pix_change(uuid),
  public.activate_store_pix_change(uuid),public.set_store_payout_destination(uuid,text,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.request_store_pix_change(text,text),public.store_pix_change_status(),public.contest_store_pix_change(uuid),
  public.pending_store_pix_changes(integer),public.store_pix_change_review(uuid),public.approve_store_pix_change(uuid),
  public.activate_store_pix_change(uuid),public.set_store_payout_destination(uuid,text,text,text) to authenticated;
revoke all on function public.read_store_pix_change_verification(uuid),public.confirm_store_pix_change_verification(uuid,text)
  from public,anon,authenticated,service_role;
grant execute on function public.read_store_pix_change_verification(uuid),public.confirm_store_pix_change_verification(uuid,text) to service_role;
notify pgrst,'reload schema';
