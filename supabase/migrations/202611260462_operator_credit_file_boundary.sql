create function private.operator_can_read_credit_documents()
returns boolean language sql stable set search_path='' as $$
  select private.operator_can('credit')
$$;
revoke all on function private.operator_can_read_credit_documents() from public,anon,authenticated,service_role;
grant execute on function private.operator_can_read_credit_documents() to authenticated;

alter policy application_documents_read on public.application_documents using (
  (select private.operator_can_read_credit_documents()) or (store_id=(select private.current_store_id())
    and (select private.store_can('documentos_ler')) and (select private.can_see_application(application_id)))
);
alter policy application_message_attachments_read on public.application_message_attachments using (
  (select private.operator_can_read_credit_documents()) or (store_id=(select private.current_store_id())
    and (select private.store_can('documentos_ler')) and (select private.can_see_application(application_id)))
);
alter policy document_ai_prechecks_read on public.document_ai_prechecks using (
  (select private.operator_can_read_credit_documents()) or (store_id=(select private.current_store_id())
    and exists(select 1 from public.application_documents d where d.id=document_ai_prechecks.document_id))
);
alter policy document_reviews_read on public.document_reviews using (
  (select private.operator_can_read_credit_documents()) or (store_id=(select private.current_store_id())
    and exists(select 1 from public.application_documents d where d.id=document_reviews.document_id))
);

-- Registered files stay private in Storage. Both the origin and the audit event require the same scope.
create or replace function public.audit_document_access(p_document_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_document public.application_documents;
begin
  select * into v_document from public.application_documents where id=p_document_id
    and ((select private.operator_can_read_credit_documents()) or (store_id=(select private.current_store_id())
      and (select private.store_can('documentos_ler')) and (select private.can_see_application(application_id))));
  if not found then raise exception 'document access denied' using errcode='42501'; end if;
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_document.store_id,v_document.application_id,(select auth.uid()),'document.accessed',
    jsonb_build_object('document_id',v_document.id,'document_type',v_document.document_type));
end $$;

create or replace function public.application_document_access(p_application_id uuid)
returns table (accessed_at timestamptz,document_type text,actor text,actor_kind text)
language plpgsql stable security definer set search_path='' as $$
declare v_operator boolean:=(select private.operator_can_read_credit_documents());
begin
  if not exists(select 1 from public.applications a where a.id=p_application_id and
    (v_operator or (a.store_id=(select private.current_store_id()) and (select private.store_can('documentos_ler'))
      and (select private.can_see_application(a.id))))) then raise exception 'document access denied' using errcode='42501'; end if;
  return query select e.created_at,e.details->>'document_type',
    case when m.role='operator' and not v_operator then 'CredMaisPay' else coalesce(u.email::text,'Usuário removido') end,
    case when m.role='operator' then 'operator' else 'store' end
  from public.audit_events e left join auth.users u on u.id=e.actor_id
  left join public.user_memberships m on m.user_id=e.actor_id
  where e.application_id=p_application_id and e.event_type='document.accessed'
  order by e.created_at desc limit 200;
end $$;

alter function public.post_application_attachment(uuid,text,text,bigint) rename to post_application_attachment_before_operator_scope;
alter function public.post_application_attachment_before_operator_scope(uuid,text,text,bigint) set schema private;
revoke all on function private.post_application_attachment_before_operator_scope(uuid,text,text,bigint) from public,anon,authenticated,service_role;
create function public.post_application_attachment(p_application_id uuid,p_object_path text,p_mime text,p_size bigint)
returns uuid language plpgsql security definer set search_path='' as $$
begin
  if not ((select private.operator_can('credit')) or (select private.store_can('propostas_complementar'))) then
    raise exception 'attachment access denied' using errcode='42501';
  end if;
  return private.post_application_attachment_before_operator_scope(p_application_id,p_object_path,p_mime,p_size);
end $$;
revoke all on function public.post_application_attachment(uuid,text,text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.post_application_attachment(uuid,text,text,bigint) to authenticated;

notify pgrst,'reload schema';
