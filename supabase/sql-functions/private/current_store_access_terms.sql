CREATE OR REPLACE FUNCTION private.current_store_access_terms() RETURNS TABLE(document_id uuid, version text, title text, store_id uuid, role_label text, body text, required boolean)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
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
