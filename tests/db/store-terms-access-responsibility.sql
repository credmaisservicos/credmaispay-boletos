do $$
declare
  v_staff uuid:=gen_random_uuid(); v_operator uuid:=gen_random_uuid(); v_other uuid:=gen_random_uuid();
  v_store uuid:=gen_random_uuid(); v_outside uuid:=gen_random_uuid(); v_release uuid:=gen_random_uuid();
  v_document uuid; v_terms jsonb;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  insert into auth.users(id,email) values (v_staff,v_staff||'@example.invalid'),(v_operator,v_operator||'@example.invalid');
  insert into public.stores(id,name,slug) values(v_store,'Unidade QA',v_store::text),(v_outside,'Sem piloto QA',v_outside::text);
  insert into public.user_memberships(user_id,store_id,role,display_name,staff_profile)
  values(v_staff,v_store,'store_staff','Equipe QA','vendedor');
  insert into public.user_memberships(user_id,role,operator_role,display_name)
  values(v_operator,'operator','analyst','Operador QA');
  insert into public.store_branch_access(user_id,store_id,role) values(v_staff,v_outside,'store_staff');
  insert into public.store_terms_publications(id,version,effective_on,documents,proposed_by,published_by,published_at)
  values(v_release,'1.0',v_today,'[]',v_other,v_operator,now());
  insert into private.store_access_terms_identity(publication_id,creditor_name,support_email)
  values(v_release,'Credora QA','suporte@example.invalid');
  insert into public.store_terms_documents(kind,version,title,body,effective_on,published_by)
  values('credenciamento','1.0','Credenciamento QA','Texto QA',v_today,v_operator);
  insert into public.store_terms_documents(kind,version,title,body,effective_on,published_by)
  values('responsabilidade_acesso','1.0','Responsabilidade QA',
    '{{pessoa.nome}} em {{unidade.nome}} · {{pessoa.funcao}}. {{empresa.razao_social}} · {{empresa.email_suporte}} · {{documento.vigencia}}',
    v_today,v_operator) returning id into v_document;
  insert into public.store_terms_pilot(store_id,enabled) values(v_store,true),(v_outside,false);
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal1','sub',v_staff)::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_outside)::text,true);
  set local role authenticated;
  if public.store_access_terms_required() then raise exception 'staff needed the clause outside the pilot'; end if;
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  if not public.store_access_terms_required() then raise exception 'new pilot employee bypassed the responsibility term'; end if;
  v_terms:=public.store_access_terms_context();
  if v_terms->>'body' is null or v_terms->>'body' not like 'Equipe QA em Unidade QA · Vendas. Credora QA · suporte@example.invalid · %'
    or v_terms->>'store_id' is distinct from v_store::text then raise exception 'the displayed terms lacked unit and role context'; end if;
  begin
    perform public.accept_store_access_terms(v_document,repeat('a',64));
    raise exception 'submitted acceptance for different evidence';
  exception when insufficient_privilege then null; end;
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_outside)::text,true);
  begin
    perform public.accept_store_access_terms(v_document,v_terms->>'sha256');
    raise exception 'recorded acceptance for a different unit';
  exception when insufficient_privilege then null; end;
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  perform public.accept_store_access_terms(v_document,v_terms->>'sha256');
  perform public.accept_store_access_terms(v_document,v_terms->>'sha256');
  if public.store_access_terms_required() then raise exception 'successful acceptance did not open the unit'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_operator)::text,true);
  v_terms:=public.store_access_terms_context();
  if v_terms->>'body' is null or v_terms->>'body' not like 'Operador QA em Painel do operador · Analista. %'
    or v_terms->>'store_id' is not null then raise exception 'operator did not receive account-scoped terms'; end if;
  perform public.accept_store_access_terms(v_document,v_terms->>'sha256');
  if public.store_access_terms_required() then raise exception 'accepted operator still blocked'; end if;
  reset role;
  if (select count(*) from public.audit_events where event_type='store.access_terms_accepted'
    and actor_id in (v_staff,v_operator))<>2 then raise exception 'responsibility terms acceptance was not idempotently audited'; end if;
  if has_table_privilege('authenticated','private.store_access_terms_acceptances','SELECT') then raise exception 'browser could inspect private evidence'; end if;
end;
$$;
