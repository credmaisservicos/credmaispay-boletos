create table public.store_terms_publications (
  id uuid primary key default gen_random_uuid(),
  version text not null check (version ~ '^[0-9]{1,6}\.[0-9]{1,6}(\.[0-9]{1,6})?$'),
  effective_on date not null,
  documents jsonb not null,
  proposed_by uuid not null,
  proposed_at timestamptz not null default now(),
  published_by uuid,
  published_at timestamptz,
  withdrawn_at timestamptz,
  check ((published_by is null)=(published_at is null)),
  check (published_by is null or (published_by<>proposed_by and withdrawn_at is null))
);

create unique index store_terms_publications_active_version
  on public.store_terms_publications(version) where withdrawn_at is null;

alter table public.store_terms_publications enable row level security;
revoke all on public.store_terms_publications from public,anon,authenticated,service_role;
grant select on public.store_terms_publications to authenticated;
create policy store_terms_publications_admin_read on public.store_terms_publications
  for select to authenticated using ((select private.operator_can('admin')));

-- Only validated release preparation will record clearance for this immutable request.
create table private.store_terms_release_clearances (
  publication_id uuid primary key references public.store_terms_publications(id),
  creditor_cnpj text not null check (private.valid_cnpj(creditor_cnpj))
);
alter table private.store_terms_release_clearances enable row level security;
revoke all on private.store_terms_release_clearances from public,anon,authenticated,service_role;

create function private.require_store_terms_administrator()
returns void language plpgsql security definer set search_path='' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'administrator required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
end;
$$;
revoke all on function private.require_store_terms_administrator() from public,anon,authenticated,service_role;

create function private.check_store_terms_effective_on(p_effective_on date)
returns void language plpgsql set search_path='' as $$
declare v_last date; v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  select max(effective_on) into v_last from public.store_terms_documents where kind='credenciamento';
  if p_effective_on is null or p_effective_on<v_today
    or (v_last is not null and (p_effective_on<=v_last or p_effective_on<v_today+30)) then
    raise exception 'invalid effective date' using errcode='22023';
  end if;
end;
$$;
revoke all on function private.check_store_terms_effective_on(date) from public,anon,authenticated,service_role;

create function public.propose_store_terms_publication(p_version text,p_effective_on date,p_documents jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_documents jsonb; v_kinds text[];
begin
  perform private.require_store_terms_administrator();
  if p_version is null or p_version !~ '^[0-9]{1,6}\.[0-9]{1,6}(\.[0-9]{1,6})?$'
    or jsonb_typeof(p_documents) is distinct from 'array' then
    raise exception 'invalid terms package' using errcode='22023';
  end if;
  if jsonb_array_length(p_documents)<>12 or pg_column_size(p_documents)>220000
    or exists(select 1 from jsonb_array_elements(p_documents) d where jsonb_typeof(d) is distinct from 'object'
      or jsonb_typeof(d->'kind') is distinct from 'string' or jsonb_typeof(d->'title') is distinct from 'string'
      or jsonb_typeof(d->'body') is distinct from 'string' or length(btrim(d->>'title')) not between 1 and 250
      or length(btrim(d->>'body')) not between 1 and 36000) then
    raise exception 'invalid terms package' using errcode='22023';
  end if;
  select array_agg(d->>'kind' order by (d->>'kind') collate "C"),
    jsonb_agg(jsonb_build_object('kind',d->>'kind','title',d->>'title','body',d->>'body') order by (d->>'kind') collate "C")
  into v_kinds,v_documents from jsonb_array_elements(p_documents) d;
  if v_kinds is distinct from array['adesao_unidade','antecipacao','aviso_alteracao','b2b','condicoes_comerciais',
       'conferencia_fraude','credenciamento','dados_pessoais','encerramento','plataforma_api','responsabilidade_acesso','texto_tela_aceite'] then
    raise exception 'incomplete terms package' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('store_terms_publication',0));
  perform private.check_store_terms_effective_on(p_effective_on);
  if exists(select 1 from public.store_terms_documents where version=p_version) then
    raise exception 'version already published' using errcode='23505';
  end if;
  insert into public.store_terms_publications(version,effective_on,documents,proposed_by)
  values(p_version,p_effective_on,v_documents,(select auth.uid())) returning id into v_id;
  return v_id;
end;
$$;

create function public.withdraw_store_terms_publication(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_store_terms_administrator();
  update public.store_terms_publications set withdrawn_at=now()
  where id=p_id and proposed_by=(select auth.uid()) and published_at is null and withdrawn_at is null;
  if not found then raise exception 'pending proposal unavailable' using errcode='42501'; end if;
end;
$$;

create function private.store_terms_release_ready(p_id uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from private.store_terms_release_clearances c join public.platform_settings s on s.singleton
    where c.publication_id=p_id and c.creditor_cnpj=upper(regexp_replace(s.beneficiary_cnpj,'[^0-9A-Za-z]','','g'))
      and btrim(s.beneficiary_legal_name)<>'' and btrim(s.beneficiary_address)<>''
      and s.support_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
      and regexp_replace(s.support_phone,'[^0-9]','','g') ~ '^[0-9]{10,13}$')
    and exists(select 1 from public.store_terms_pilot p join public.stores s on s.id=p.store_id where p.enabled and s.active);
$$;
revoke all on function private.store_terms_release_ready(uuid) from public,anon,authenticated,service_role;

create function public.store_terms_publication_ready(p_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select (select private.operator_can('admin')) and private.store_terms_release_ready(p_id);
$$;

create function public.publish_store_terms(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_release public.store_terms_publications; v_actor uuid:=(select auth.uid());
begin
  perform private.require_store_terms_administrator();
  perform pg_advisory_xact_lock(hashtextextended('store_terms_publication',0));
  select * into v_release from public.store_terms_publications where id=p_id for update;
  if not found or v_release.withdrawn_at is not null or v_release.published_at is not null then
    raise exception 'pending proposal unavailable' using errcode='22023';
  end if;
  if v_release.proposed_by=v_actor then raise exception 'a second administrator is required' using errcode='42501'; end if;
  if not private.store_terms_release_ready(p_id) then
    raise exception 'terms release is not ready' using errcode='55000';
  end if;
  perform private.check_store_terms_effective_on(v_release.effective_on);
  insert into public.store_terms_documents(kind,version,title,body,effective_on,published_by)
  select d.kind,v_release.version,d.title,d.body,v_release.effective_on,v_actor
  from jsonb_to_recordset(v_release.documents) as d(kind text,title text,body text);
  update public.store_terms_publications set published_at=now(),published_by=v_actor where id=p_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  select p.store_id,v_actor,'store.terms_published',jsonb_build_object('publication_id',p_id,'version',v_release.version,
    'effective_on',v_release.effective_on,'proposed_by',v_release.proposed_by)
  from public.store_terms_pilot p join public.stores s on s.id=p.store_id where p.enabled and s.active;
end;
$$;

revoke all on function public.propose_store_terms_publication(text,date,jsonb),public.withdraw_store_terms_publication(uuid),
  public.store_terms_publication_ready(uuid),public.publish_store_terms(uuid) from public,anon,authenticated,service_role;
grant execute on function public.propose_store_terms_publication(text,date,jsonb),public.withdraw_store_terms_publication(uuid),
  public.store_terms_publication_ready(uuid),public.publish_store_terms(uuid) to authenticated;
