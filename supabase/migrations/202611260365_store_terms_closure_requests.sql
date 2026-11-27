create table private.store_terms_closure_requests (
  store_id uuid primary key references public.stores(id),
  acceptance_id uuid not null references public.store_terms_acceptances(id),
  requested_by uuid not null references auth.users(id),
  requested_at timestamptz not null default now()
);
alter table private.store_terms_closure_requests enable row level security;
revoke all on private.store_terms_closure_requests from public,anon,authenticated,service_role;

create function public.store_terms_closure_context()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('acceptance_id',coalesce(r.acceptance_id,a.id),'requested_at',r.requested_at)
  from public.store_terms_pilot p
  join lateral (
    select e.id from public.store_terms_acceptances e join public.store_terms_documents d on d.id=e.document_id
    where e.store_id=p.store_id and d.kind in ('credenciamento','adesao_unidade')
    order by d.effective_on desc,e.accepted_at desc,e.id limit 1
  ) a on true
  left join private.store_terms_closure_requests r on r.store_id=p.store_id
  where p.store_id=(select private.current_store_id()) and p.enabled and (select private.is_store_admin());
$$;

create function public.request_store_terms_closure(p_acceptance_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_context jsonb;
begin
  v_context:=public.store_terms_closure_context();
  if v_context is null or (v_context->>'acceptance_id')::uuid is distinct from p_acceptance_id then
    raise exception 'closure request unavailable for this store' using errcode='42501';
  end if;
  insert into private.store_terms_closure_requests(store_id,acceptance_id,requested_by) values(v_store,p_acceptance_id,v_actor)
  on conflict(store_id) do nothing;
  if found then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_store,v_actor,'store.terms_closure_requested',jsonb_build_object('acceptance_id',p_acceptance_id));
  end if;
  return true;
end;
$$;

create function public.store_terms_closure_requests(p_publication_id uuid)
returns table(store_id uuid,store_name text,requested_at timestamptz)
language sql stable security definer set search_path='' as $$
  select s.id,s.name,c.requested_at
  from private.store_terms_closure_requests c
  join public.stores s on s.id=c.store_id
  join public.store_terms_acceptances a on a.id=c.acceptance_id
  join public.store_terms_publications p on p.version=a.document_version and p.published_at is not null
  where p.id=p_publication_id and (select private.operator_can('admin'))
  order by c.requested_at,c.store_id;
$$;
revoke all on function public.store_terms_closure_context(),public.request_store_terms_closure(uuid),public.store_terms_closure_requests(uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.store_terms_closure_context(),public.request_store_terms_closure(uuid),public.store_terms_closure_requests(uuid)
  to authenticated;
