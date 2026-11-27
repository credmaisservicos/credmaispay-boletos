-- These accounts use the same Auth session. Their membership class never matches a legacy operator policy.
alter table public.user_memberships add column operator_function text check (operator_function in ('collection','support','auditor'));
alter table public.user_memberships drop constraint user_memberships_role_check;
alter table public.user_memberships add constraint user_memberships_role_check
  check (role in ('operator','operator_function','store_admin','store_staff','field_agent'));
alter table public.user_memberships drop constraint membership_role_store_pair;
alter table public.user_memberships add constraint membership_role_store_pair check (
  (role in ('operator','operator_function','field_agent') and store_id is null)
  or (role in ('store_admin','store_staff') and store_id is not null)
);
alter table public.user_memberships add constraint user_memberships_operator_function_pair
  check ((role='operator_function')=(operator_function is not null));

create or replace function private.mfa_satisfied()
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select auth.jwt()->>'aal'),'')='aal2'
    or (not exists(select 1 from public.user_memberships m where m.user_id=(select auth.uid())
      and m.role in ('operator','operator_function') and m.active)
      and not exists(select 1 from auth.mfa_factors f where f.user_id=(select auth.uid()) and f.status='verified'))
$$;

create or replace function public.operator_mfa_required()
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select auth.jwt()->>'aal'),'')<>'aal2'
    and exists(select 1 from public.user_memberships m where m.user_id=(select auth.uid())
      and m.role in ('operator','operator_function') and m.active)
$$;

-- Scoped operators accept the same version of the responsibility terms before accessing their workspace.
create or replace function private.current_store_access_terms()
returns table (document_id uuid,version text,title text,store_id uuid,role_label text,body text,required boolean)
language sql stable set search_path='' as $$
  with actor as (
    select resolved.store_id,case when m.role='operator_function' then 'operator' else coalesce(resolved.role,m.role) end as role,
      case when m.role='operator' then case m.operator_role
        when 'admin' then 'Administrador da operação' when 'analyst' then 'Analista' when 'finance' then 'Financeiro' end
        when m.role='operator_function' then case m.operator_function
          when 'collection' then 'Cobrança' when 'support' then 'Atendimento' when 'auditor' then 'Auditor' end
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

create function private.operator_function_can(p_capability text)
returns boolean language sql stable security definer set search_path='' as $$
  select (select private.mfa_satisfied()) and not (select public.store_access_terms_required())
    and exists(select 1 from public.user_memberships m where m.user_id=(select auth.uid()) and m.active and m.role='operator_function'
      and (p_capability,m.operator_function) in (
        ('collection_read','collection'),('record_collection_contact','collection'),
        ('support_read','support'),('reply_support_ticket','support'),
        ('audit_read','auditor'),('credit_document_read','auditor')
      ))
$$;
revoke all on function private.operator_function_can(text) from public,anon,authenticated,service_role;

-- During enrollment only the signed-in user's role and MFA requirement are exposed.
create function public.operator_function_profile()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('function',m.operator_function,'needs_mfa',(select public.operator_mfa_required()),
    'terms_required',(select private.mfa_satisfied()) and (select public.store_access_terms_required()))
  from public.user_memberships m where m.user_id=(select auth.uid()) and m.active and m.role='operator_function'
$$;

create function public.set_operator_function_access(p_user_id uuid,p_function text,p_active boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_user_id is null or p_function is null or p_function not in ('collection','support','auditor') or p_active is null then
    raise exception 'invalid operator function' using errcode='22023'; end if;
  insert into public.user_memberships as m(user_id,role,operator_function,active)
  values(p_user_id,'operator_function',p_function,p_active)
  on conflict(user_id) do update set operator_function=excluded.operator_function,active=excluded.active
    where m.role='operator_function';
  if not found then raise exception 'user already has another membership' using errcode='23505'; end if;
  insert into public.audit_events(actor_id,event_type,details)
  values((select auth.uid()),'operator.function_access_changed',jsonb_build_object('user_id',p_user_id,'function',p_function,'active',p_active));
  return true;
end $$;

create function public.operator_function_team()
returns table (user_id uuid,email text,operator_function text,active boolean)
language plpgsql stable security definer set search_path='' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  return query select m.user_id,u.email::text,m.operator_function,m.active
  from public.user_memberships m join auth.users u on u.id=m.user_id where m.role='operator_function' order by m.created_at,m.user_id;
end $$;

revoke all on function public.operator_function_profile(),public.set_operator_function_access(uuid,text,boolean),public.operator_function_team()
  from public,anon,authenticated,service_role;
grant execute on function public.operator_function_profile(),public.set_operator_function_access(uuid,text,boolean),public.operator_function_team()
  to authenticated;

notify pgrst,'reload schema';
