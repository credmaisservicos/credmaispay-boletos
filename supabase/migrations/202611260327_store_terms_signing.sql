create table public.store_terms_offers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  document_id uuid not null references public.store_terms_documents(id),
  representative_id uuid not null,
  rendered_body text not null check (btrim(rendered_body)<>'' and rendered_body !~ '\{\{|\}\}'),
  commercial_annex text not null check (btrim(commercial_annex)<>'' and commercial_annex !~ '\{\{|\}\}'),
  representative_name text not null check (btrim(representative_name)<>''),
  representative_cpf_masked text not null check (representative_cpf_masked ~ '^\*{3}\.[0-9]{3}\.[0-9]{3}-\*{2}$'),
  representative_role text not null check (btrim(representative_role)<>''),
  authority_verified_by uuid not null,
  authority_verified_at timestamptz not null,
  unique (store_id,document_id,representative_id)
);

alter table public.store_terms_offers enable row level security;
revoke all on public.store_terms_offers from public,anon,authenticated,service_role;
create trigger immutable_store_terms_offers before update or delete on public.store_terms_offers
  for each row execute function private.prevent_published_store_terms_changes();

create table private.store_terms_signing_challenges (
  id uuid primary key,
  offer_id uuid not null references public.store_terms_offers(id),
  store_id uuid not null references public.stores(id),
  actor_id uuid not null,
  phone text not null,
  email text not null,
  phone_hash text not null check (phone_hash ~ '^[0-9a-f]{64}$'),
  email_hash text not null check (email_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  attempts integer not null default 0 check (attempts between 0 and 5),
  consumed_at timestamptz
);
create index store_terms_challenges_recent on private.store_terms_signing_challenges(store_id,created_at desc);
alter table private.store_terms_signing_challenges enable row level security;
revoke all on private.store_terms_signing_challenges from public,anon,authenticated,service_role;

create function private.current_store_terms_document(p_is_branch boolean)
returns setof public.store_terms_documents language sql stable set search_path='' as $$
  select d.* from public.store_terms_documents d
  where d.kind=case when p_is_branch then 'adesao_unidade' else 'credenciamento' end
    and d.effective_on<=(now() at time zone 'America/Sao_Paulo')::date
  order by d.effective_on desc,d.published_at desc,d.id desc limit 1;
$$;
revoke all on function private.current_store_terms_document(boolean) from public,anon,authenticated,service_role;

-- Both the authenticated review and the service-side verification use the same current offer.
create function private.available_store_terms_offer(p_store_id uuid,p_actor uuid)
returns table (offer_id uuid,document_id uuid,version text,title text,document_hash text,effective_on date,phone text,email text)
language sql stable set search_path='' as $$
  select o.id,d.id,d.version,d.title,d.body_sha256,d.effective_on,
    regexp_replace(s.responsible_phone,'[^0-9]','','g'),lower(btrim(s.responsible_email))
  from public.stores s
  join public.store_terms_pilot p on p.store_id=s.id and p.enabled
  cross join lateral private.current_store_terms_document(s.parent_store_id is not null) d
  join public.store_terms_offers o on o.store_id=s.id and o.document_id=d.id and o.representative_id=p_actor
  join auth.users u on u.id=p_actor and lower(btrim(u.email))=lower(btrim(s.responsible_email))
  join public.user_memberships m on m.user_id=u.id and m.active
  where s.id=p_store_id and s.active and length(regexp_replace(s.responsible_phone,'[^0-9]','','g')) in (10,11)
    and s.responsible_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    and ((m.store_id=s.id and m.role='store_admin') or (m.store_id is distinct from s.id
      and m.role in ('store_admin','store_staff') and (
        (m.role='store_admin' and m.store_id=s.parent_store_id and exists(select 1 from public.stores h where h.id=m.store_id and h.active))
        or exists(select 1 from public.store_branch_access a where a.user_id=p_actor and a.store_id=s.id and a.role='store_admin')
      )));
$$;
revoke all on function private.available_store_terms_offer(uuid,uuid) from public,anon,authenticated,service_role;

create function public.store_terms_signing_context()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',o.id,'version',a.version,'title',a.title,'effective_on',a.effective_on,
    'body',o.rendered_body,'annex',o.commercial_annex,'representative_name',o.representative_name,
    'challenge_id',(select c.id from private.store_terms_signing_challenges c where c.store_id=o.store_id
      and c.offer_id=o.id and c.actor_id=o.representative_id and c.consumed_at is null
      and c.created_at>now()-interval '10 minutes' order by c.created_at desc limit 1),
    'accepted',exists(select 1 from public.store_terms_acceptances e
      where e.store_id=o.store_id and e.document_id=o.document_id and e.accepted_by=o.representative_id))
  from private.available_store_terms_offer((select private.current_store_id()),(select auth.uid())) a
  join public.store_terms_offers o on o.id=a.offer_id where (select private.is_store_admin());
$$;

create function public.begin_store_terms_signing(p_offer uuid,p_actor uuid,p_id uuid,p_phone_hash text,p_email_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_store uuid; v_context record;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select store_id into v_store from public.store_terms_offers where id=p_offer and representative_id=p_actor;
  if not found then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('store_terms_signing:'||v_store::text,0));
  delete from private.store_terms_signing_challenges where store_id=v_store and created_at<now()-interval '1 day';
  select * into v_context from private.available_store_terms_offer(v_store,p_actor) where offer_id=p_offer;
  if not found or exists(select 1 from public.store_terms_acceptances where store_id=v_store and document_id=v_context.document_id and accepted_by=p_actor) then
    return null;
  end if;
  if exists(select 1 from private.store_terms_signing_challenges where store_id=v_store and offer_id=p_offer and actor_id=p_actor
    and consumed_at is null and created_at>now()-interval '10 minutes')
    or (select count(*) from private.store_terms_signing_challenges where store_id=v_store and created_at>now()-interval '1 hour')>=3 then
    return null;
  end if;
  insert into private.store_terms_signing_challenges(id,offer_id,store_id,actor_id,phone,email,phone_hash,email_hash)
  values(p_id,p_offer,v_store,p_actor,v_context.phone,v_context.email,p_phone_hash,p_email_hash);
  return jsonb_build_object('id',p_id,'phone',v_context.phone,'email',v_context.email);
end;
$$;

create function public.finish_store_terms_signing(p_offer uuid,p_actor uuid,p_id uuid,p_phone_hash text,p_email_hash text,
  p_ip inet,p_user_agent text,p_aal text)
returns text language plpgsql security definer set search_path='' as $$
declare v_challenge private.store_terms_signing_challenges; v_context record; v_offer public.store_terms_offers; v_acceptance uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_ip is null or p_aal is null or p_aal not in ('aal1','aal2') then return 'unavailable'; end if;
  select * into v_challenge from private.store_terms_signing_challenges
    where id=p_id and offer_id=p_offer and actor_id=p_actor for update;
  if not found then return 'unavailable'; end if;
  select * into v_context from private.available_store_terms_offer(v_challenge.store_id,p_actor) where offer_id=p_offer;
  if not found or v_context.email<>v_challenge.email or v_context.phone<>v_challenge.phone then return 'unavailable'; end if;
  if v_challenge.consumed_at is not null then return 'accepted'; end if;
  if v_challenge.created_at<=now()-interval '10 minutes' then return 'expired'; end if;
  if v_challenge.attempts>=5 then return 'locked'; end if;
  if p_phone_hash is distinct from v_challenge.phone_hash or p_email_hash is distinct from v_challenge.email_hash then
    update private.store_terms_signing_challenges set attempts=attempts+1 where id=p_id;
    return 'wrong_code';
  end if;
  select * into v_offer from public.store_terms_offers where id=p_offer;
  insert into public.store_terms_acceptances(store_id,document_id,document_version,document_sha256,
    rendered_body,commercial_annex,accepted_by,representative_name,representative_cpf_masked,representative_role,authority_declaration,ip,user_agent,aal)
  values(v_offer.store_id,v_offer.document_id,v_context.version,v_context.document_hash,
    v_offer.rendered_body,v_offer.commercial_annex,p_actor,v_offer.representative_name,v_offer.representative_cpf_masked,v_offer.representative_role,
    'Declaro que tenho poderes para representar a loja e aceito o contrato apresentado e seus anexos.',p_ip,left(coalesce(p_user_agent,''),512),p_aal)
  on conflict(store_id,document_id,accepted_by) do nothing returning id into v_acceptance;
  if v_acceptance is not null then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_offer.store_id,p_actor,'store.terms_accepted',jsonb_build_object('acceptance_id',v_acceptance,'offer_id',p_offer,
      'version',v_context.version,'document_sha256',v_context.document_hash,'authority_verified_by',v_offer.authority_verified_by));
  end if;
  update private.store_terms_signing_challenges set consumed_at=now() where id=p_id;
  return 'accepted';
end;
$$;

revoke all on function public.store_terms_signing_context() from public,anon,authenticated,service_role;
grant execute on function public.store_terms_signing_context() to authenticated;
revoke all on function public.begin_store_terms_signing(uuid,uuid,uuid,text,text),
  public.finish_store_terms_signing(uuid,uuid,uuid,text,text,inet,text,text) from public,anon,authenticated,service_role;
grant execute on function public.begin_store_terms_signing(uuid,uuid,uuid,text,text),
  public.finish_store_terms_signing(uuid,uuid,uuid,text,text,inet,text,text) to service_role;
