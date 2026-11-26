insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('store-terms-representation','store-terms-representation',false,5242880,array['application/pdf','image/jpeg','image/png'])
on conflict(id) do nothing;

create table public.store_terms_representation (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  representative_id uuid not null,
  kind text not null check (kind in ('contrato_social','procuracao','ccmei')),
  object_path text not null unique,
  status text not null default 'uploading' check (status in ('uploading','pending','approved','rejected','upload_expired')),
  created_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text
);
create index store_terms_representation_history on public.store_terms_representation(store_id,created_at desc);
create unique index store_terms_representation_open on public.store_terms_representation(store_id,representative_id)
  where status in ('uploading','pending');
alter table public.store_terms_representation enable row level security;
revoke all on public.store_terms_representation from public,anon,authenticated,service_role;
grant select on public.store_terms_representation to authenticated;
create policy store_terms_representation_read on public.store_terms_representation for select to authenticated
  using ((select private.operator_can('admin')) or (
    store_id=(select private.current_store_id()) and representative_id=(select auth.uid()) and (select private.is_store_admin())
  ));

create function public.reserve_store_terms_representation(p_kind text,p_extension text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_id uuid:=gen_random_uuid(); v_path text;
begin
  if not (select private.is_store_admin()) or not exists(select 1 from public.store_terms_pilot where store_id=v_store and enabled) then
    raise exception 'unit is not authorized' using errcode='42501';
  end if;
  if p_kind is null or p_kind not in ('contrato_social','procuracao','ccmei') or p_extension is null or p_extension not in ('pdf','jpg','png') then
    raise exception 'invalid representation document' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('store_terms_representation:'||v_store::text||':'||v_actor::text,0));
  update public.store_terms_representation set status='upload_expired'
  where store_id=v_store and representative_id=v_actor and status='uploading' and created_at<now()-interval '15 minutes';
  if (select count(*) from public.store_terms_representation where store_id=v_store and representative_id=v_actor and created_at>now()-interval '1 hour')>=3 then
    raise exception 'too many representation documents' using errcode='55000';
  end if;
  v_path:=v_store::text||'/'||v_id::text||'.'||p_extension;
  insert into public.store_terms_representation(id,store_id,representative_id,kind,object_path)
  values(v_id,v_store,v_actor,p_kind,v_path);
  return jsonb_build_object('id',v_id,'path',v_path);
end;
$$;

create function public.submit_store_terms_representation(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not (select private.is_store_admin()) then raise exception 'unit administrator required' using errcode='42501'; end if;
  update public.store_terms_representation p set status='pending'
  where p.id=p_id and p.store_id=(select private.current_store_id()) and p.representative_id=(select auth.uid())
    and p.status='uploading' and p.created_at>=now()-interval '15 minutes'
    and exists(select 1 from storage.objects o where o.bucket_id='store-terms-representation' and o.name=p.object_path);
  if not found then raise exception 'representation upload unavailable' using errcode='55000'; end if;
end;
$$;

create function public.access_store_terms_representation(p_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare v_proof public.store_terms_representation;
begin
  if not (select private.operator_can('admin')) then return null; end if;
  select * into v_proof from public.store_terms_representation where id=p_id and status in ('pending','approved','rejected');
  if not found then return null; end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_proof.store_id,(select auth.uid()),'store.terms_representation_accessed',jsonb_build_object('proof_id',p_id));
  return v_proof.object_path;
end;
$$;

create function public.review_store_terms_representation(p_id uuid,p_approve boolean,p_note text)
returns void language plpgsql security definer set search_path='' as $$
declare v_store uuid; v_actor uuid:=(select auth.uid());
begin
  perform private.require_store_terms_administrator();
  if p_approve is null or (not p_approve and length(btrim(coalesce(p_note,''))) not between 5 and 500) then
    raise exception 'review reason required' using errcode='22023';
  end if;
  select p.store_id into v_store from public.store_terms_representation p where p.id=p_id and p.status='pending'
    and exists(select 1 from storage.objects o where o.bucket_id='store-terms-representation' and o.name=p.object_path) for update;
  if not found or not exists(select 1 from public.audit_events a where a.store_id=v_store and a.actor_id=v_actor
    and a.event_type='store.terms_representation_accessed' and a.details->>'proof_id'=p_id::text and a.created_at>=now()-interval '1 day') then
    raise exception 'open the document before completing review' using errcode='55000';
  end if;
  update public.store_terms_representation set status=case when p_approve then 'approved' else 'rejected' end,
    reviewed_by=v_actor,reviewed_at=now(),review_note=case when not p_approve then btrim(p_note) end where id=p_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'store.terms_representation_reviewed',jsonb_build_object('proof_id',p_id,'approved',p_approve));
end;
$$;

revoke all on function public.reserve_store_terms_representation(text,text),public.submit_store_terms_representation(uuid),
  public.access_store_terms_representation(uuid),public.review_store_terms_representation(uuid,boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.reserve_store_terms_representation(text,text),public.submit_store_terms_representation(uuid),
  public.access_store_terms_representation(uuid),public.review_store_terms_representation(uuid,boolean,text) to authenticated;

alter table public.store_terms_offers add column authority_proof_id uuid not null references public.store_terms_representation(id);
create function private.check_store_terms_offer_proof()
returns trigger language plpgsql set search_path='' as $$
begin
  if not exists(select 1 from public.store_terms_representation p where p.id=new.authority_proof_id and p.store_id=new.store_id
    and p.representative_id=new.representative_id and p.status='approved' and p.reviewed_by=new.authority_verified_by
    and p.reviewed_at=new.authority_verified_at) then
    raise exception 'verified proof of authority required' using errcode='55000';
  end if;
  return new;
end;
$$;
revoke all on function private.check_store_terms_offer_proof() from public,anon,authenticated,service_role;
create trigger store_terms_offer_verified_proof before insert on public.store_terms_offers
  for each row execute function private.check_store_terms_offer_proof();
