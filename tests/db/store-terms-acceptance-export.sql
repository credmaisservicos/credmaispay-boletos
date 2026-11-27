-- requires: store-terms-evidence.sql
do $$
declare
  v_admin uuid:=gen_random_uuid(); v_analyst uuid:=gen_random_uuid();
  v_publication uuid:=gen_random_uuid(); v_proposal uuid:=gen_random_uuid();
  v_acceptance public.store_terms_acceptances; v_other public.store_terms_documents; v_rows jsonb;
begin
  select * into strict v_acceptance from public.store_terms_acceptances where rendered_body='Texto aceito QA';
  insert into auth.users(id,email) values(v_admin,v_admin||'@example.invalid'),(v_analyst,v_analyst||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_admin,'operator','admin'),(v_analyst,'operator','analyst');
  insert into public.store_terms_publications(id,version,effective_on,documents,proposed_by,published_by,published_at)
  values(v_publication,v_acceptance.document_version,current_date,'[]',v_analyst,v_admin,now());
  insert into public.store_terms_publications(id,version,effective_on,documents,proposed_by)
  values(v_proposal,'9.1',current_date,'[]',v_admin);
  insert into public.store_terms_documents(kind,version,title,body,effective_on,published_by)
  values('credenciamento','2.0','Contrato QA','Outro termo QA',current_date,v_admin) returning * into v_other;
  insert into public.store_terms_acceptances(store_id,document_id,document_version,document_sha256,rendered_body,commercial_annex,
    accepted_by,representative_name,representative_cpf_masked,representative_role,authority_declaration,ip,user_agent,aal)
  values(v_acceptance.store_id,v_other.id,v_other.version,v_other.body_sha256,'Outro termo QA','Outro anexo QA',
    v_acceptance.accepted_by,'Responsável QA','***.123.456-**','Responsável','Concordo','192.0.2.10','QA','aal2');
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_analyst)::text,true);
  set local role authenticated;
  begin
    perform public.export_store_terms_acceptances(v_publication);
    raise exception 'analyst exported acceptance evidence';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_admin)::text,true);
  if public.export_store_terms_acceptances(v_proposal) is not null then raise exception 'a draft returned a report'; end if;
  v_rows:=public.export_store_terms_acceptances(v_publication);
  if jsonb_array_length(v_rows)<>1 or v_rows #>> '{0,acceptance_id}' is distinct from v_acceptance.id::text
    or v_rows #>> '{0,rendered_sha256}' is distinct from v_acceptance.rendered_sha256
    or (v_rows->0) ?| array['representative_cpf_masked','ip','user_agent'] then
    raise exception 'the export did not scope evidence to the requested published version';
  end if;
  reset role;
  if (select count(*) from public.audit_events where actor_id=v_admin and event_type='data.exported'
    and details->>'scope'='operador/contratos-loja' and details->>'publication_id'=v_publication::text
    and details->>'row_count'='1')<>1 then raise exception 'the contract export was not audited'; end if;
end;
$$;
