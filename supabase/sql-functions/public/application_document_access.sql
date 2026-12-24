CREATE OR REPLACE FUNCTION public.application_document_access(p_application_id uuid) RETURNS TABLE(accessed_at timestamp with time zone, document_type text, actor text, actor_kind text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_operator boolean:=(select private.operator_can_read_credit_documents());
begin
  if not exists(select 1 from public.applications a where a.id=p_application_id and
    (v_operator or (a.store_id=(select private.current_store_id()) and (select private.store_can('documentos_ler'))
      and (select private.can_see_application(a.id))))) then raise exception 'document access denied' using errcode='42501'; end if;
  return query select e.created_at,e.details->>'document_type',
    case when m.role in ('operator','operator_function') and not v_operator then 'CredCompras' else coalesce(u.email::text,'Usuário removido') end,
    case when m.role in ('operator','operator_function') then 'operator' else 'store' end
  from public.audit_events e left join auth.users u on u.id=e.actor_id
  left join public.user_memberships m on m.user_id=e.actor_id
  where e.application_id=p_application_id and e.event_type='document.accessed'
  order by e.created_at desc limit 200;
end $$;
