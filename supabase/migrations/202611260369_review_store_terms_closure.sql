alter table private.store_terms_closure_requests
  add column reviewed_by uuid references auth.users(id),
  add column reviewed_at timestamptz,
  add check ((reviewed_by is null)=(reviewed_at is null) and coalesce(reviewed_at>=requested_at,true));

create or replace function public.store_terms_closure_context()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('acceptance_id',coalesce(r.acceptance_id,a.id),'requested_at',r.requested_at,'reviewed_at',r.reviewed_at)
  from public.store_terms_pilot p
  join lateral (
    select e.id from public.store_terms_acceptances e join public.store_terms_documents d on d.id=e.document_id
    where e.store_id=p.store_id and d.kind in ('credenciamento','adesao_unidade')
    order by d.effective_on desc,e.accepted_at desc,e.id limit 1
  ) a on true
  left join private.store_terms_closure_requests r on r.store_id=p.store_id
  where p.store_id=(select private.current_store_id()) and p.enabled and (select private.is_store_admin());
$$;

drop function public.store_terms_closure_requests(uuid);
create function public.store_terms_closure_requests(p_publication_id uuid)
returns table(store_id uuid,store_name text,requested_at timestamptz,reviewed_at timestamptz)
language sql stable security definer set search_path='' as $$
  select s.id,s.name,c.requested_at,c.reviewed_at
  from private.store_terms_closure_requests c
  join public.stores s on s.id=c.store_id
  join public.store_terms_acceptances a on a.id=c.acceptance_id
  join public.store_terms_publications p on p.version=a.document_version and p.published_at is not null
  where p.id=p_publication_id and (select private.operator_can('admin'))
  order by c.reviewed_at nulls first,c.requested_at,c.store_id;
$$;

create function public.review_store_terms_closure(p_publication_id uuid,p_store_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=(select auth.uid()); v_request private.store_terms_closure_requests;
begin
  perform private.require_store_terms_administrator();
  select c.* into v_request from private.store_terms_closure_requests c
  join public.store_terms_acceptances a on a.id=c.acceptance_id
  join public.store_terms_publications p on p.version=a.document_version and p.published_at is not null
  where p.id=p_publication_id and c.store_id=p_store_id for update of c;
  if not found then raise exception 'closure request unavailable for this publication' using errcode='42501'; end if;
  if v_request.reviewed_at is not null then return true; end if;
  update private.store_terms_closure_requests set reviewed_at=now(),reviewed_by=v_actor where store_id=p_store_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(p_store_id,v_actor,'store.terms_closure_reviewed',jsonb_build_object('publication_id',p_publication_id,'acceptance_id',v_request.acceptance_id));
  return true;
end;
$$;
revoke all on function public.store_terms_closure_requests(uuid),public.review_store_terms_closure(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.store_terms_closure_requests(uuid),public.review_store_terms_closure(uuid,uuid)
  to authenticated;
