create table private.store_access_terms_identity (
  publication_id uuid primary key references public.store_terms_publications(id),
  creditor_name text not null check (btrim(creditor_name)<>''),
  support_email text not null check (btrim(support_email)<>'')
);
alter table private.store_access_terms_identity enable row level security;
revoke all on private.store_access_terms_identity from public,anon,authenticated,service_role;

create function private.record_store_access_terms_identity()
returns trigger language plpgsql set search_path='' as $$
begin
  insert into private.store_access_terms_identity(publication_id,creditor_name,support_email)
  select new.id,btrim(beneficiary_legal_name),btrim(support_email) from public.platform_settings where singleton;
  return new;
end;
$$;
create trigger record_store_access_terms_identity after update of published_at on public.store_terms_publications
  for each row when (old.published_at is null and new.published_at is not null)
  execute function private.record_store_access_terms_identity();

create table private.store_access_terms_acceptances (
  user_id uuid not null references auth.users(id),
  document_id uuid not null references public.store_terms_documents(id),
  store_id uuid references public.stores(id),
  role_label text not null,
  rendered_body text not null check (btrim(rendered_body)<>'' and rendered_body !~ '\{\{|\}\}'),
  rendered_sha256 text generated always as (encode(extensions.digest(rendered_body,'sha256'),'hex')) stored,
  accepted_at timestamptz not null default now(),
  aal text not null check (aal in ('aal1','aal2')),
  unique nulls not distinct (user_id,document_id,store_id)
);
alter table private.store_access_terms_acceptances enable row level security;
revoke all on private.store_access_terms_acceptances from public,anon,authenticated,service_role;

create function private.current_store_access_terms()
returns table (document_id uuid,version text,title text,store_id uuid,role_label text,body text,required boolean)
language sql stable set search_path='' as $$
  with actor as (
    select resolved.store_id,coalesce(resolved.role,m.role) as role,
      case when m.role='operator' then case m.operator_role
        when 'admin' then 'Administrador da operação' when 'analyst' then 'Analista' when 'finance' then 'Financeiro' end
        when resolved.role='store_admin' then 'Responsável da unidade'
        when resolved.role='store_staff' then case resolved.staff_profile
          when 'vendedor' then 'Vendas' when 'caixa' then 'Caixa' else 'Gerência' end end as role_label,
      btrim(regexp_replace(coalesce(nullif(btrim(m.display_name),''),nullif(btrim(u.raw_user_meta_data->>'full_name'),''),u.email),
        '[[:cntrl:]{}]+',' ','g')) as actor_name
    from public.user_memberships m join auth.users u on u.id=m.user_id
    left join lateral private.active_unit() resolved on m.role in ('store_admin','store_staff')
    where m.user_id=(select auth.uid()) and m.active and (select private.mfa_satisfied())
  )
  select d.id,d.version,d.title,actor.store_id,actor.role_label,
    replace(replace(replace(replace(replace(replace(d.body,
      '{{documento.vigencia}}',to_char(d.effective_on,'DD/MM/YYYY')),
      '{{empresa.razao_social}}',identity.creditor_name),'{{empresa.email_suporte}}',identity.support_email),
      '{{pessoa.nome}}',nullif(actor.actor_name,'')),'{{pessoa.funcao}}',actor.role_label),
      '{{unidade.nome}}',coalesce(btrim(regexp_replace(s.name,'[[:cntrl:]{}]+',' ','g')),'Painel do operador')),
    not exists(select 1 from private.store_access_terms_acceptances a where a.user_id=(select auth.uid())
      and a.document_id=d.id and a.store_id is not distinct from actor.store_id)
  from actor
  left join public.stores s on s.id=actor.store_id
  left join public.store_terms_pilot flag on flag.store_id=s.id and flag.enabled
  left join lateral private.applicable_store_terms_document(s.id,s.parent_store_id is not null) unit_doc on flag.enabled
  join public.store_terms_documents d on d.kind='responsabilidade_acesso'
    and d.effective_on<=(now() at time zone 'America/Sao_Paulo')::date
    and (actor.role='operator' or (actor.store_id is not null and d.version=unit_doc.version))
  join public.store_terms_publications p on p.version=d.version and p.published_at is not null
  join private.store_access_terms_identity identity on identity.publication_id=p.id
  where actor.role_label is not null and (actor.role<>'operator' or exists(
    select 1 from public.store_terms_pilot pilot join public.stores active on active.id=pilot.store_id and active.active where pilot.enabled
  ))
  order by d.effective_on desc,d.published_at desc,d.id desc limit 1;
$$;

create function public.store_access_terms_required()
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select t.required from private.current_store_access_terms() t),false);
$$;

create function public.store_access_terms_context()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',t.document_id,'version',t.version,'title',t.title,'store_id',t.store_id,'body',t.body,
    'sha256',encode(extensions.digest(t.body,'sha256'),'hex'))
  from private.current_store_access_terms() t where t.required and btrim(t.body)<>'' and t.body !~ '\{\{|\}\}';
$$;

create function public.accept_store_access_terms(p_document_id uuid,p_rendered_sha256 text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_term record; v_aal text:=coalesce((select auth.jwt()->>'aal'),'aal1');
begin
  select * into v_term from private.current_store_access_terms();
  if not found or v_term.document_id is distinct from p_document_id or v_term.body is null or btrim(v_term.body)=''
    or v_term.body ~ '\{\{|\}\}' or p_rendered_sha256 is distinct from encode(extensions.digest(v_term.body,'sha256'),'hex') then
    raise exception 'access terms changed or unavailable' using errcode='42501';
  end if;
  if not v_term.required then return true; end if;
  insert into private.store_access_terms_acceptances(user_id,document_id,store_id,role_label,rendered_body,aal)
  values((select auth.uid()),v_term.document_id,v_term.store_id,v_term.role_label,v_term.body,v_aal) on conflict do nothing;
  if found then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_term.store_id,(select auth.uid()),'store.access_terms_accepted',jsonb_build_object(
      'document_id',v_term.document_id,'version',v_term.version,'rendered_sha256',p_rendered_sha256,'aal',v_aal));
  end if;
  return true;
end;
$$;

revoke all on function private.record_store_access_terms_identity(),private.current_store_access_terms(),
  public.store_access_terms_required(),public.store_access_terms_context(),public.accept_store_access_terms(uuid,text)
  from public,anon,authenticated,service_role;
grant execute on function public.store_access_terms_required(),public.store_access_terms_context(),public.accept_store_access_terms(uuid,text)
  to authenticated;
