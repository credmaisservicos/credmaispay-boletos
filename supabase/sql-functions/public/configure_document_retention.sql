CREATE OR REPLACE FUNCTION public.configure_document_retention(p_attachment_days integer, p_document_days integer, p_approval_days integer, p_rejected_days integer, p_version integer, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not(select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  if length(trim(coalesce(p_reason,''))) not between 3 and 300 then raise exception 'reason required' using errcode='22023'; end if;
  update public.document_retention_policy set attachment_days=p_attachment_days,document_days=p_document_days,expired_approval_days=p_approval_days,rejected_days=p_rejected_days,
    version=version+1,updated_at=now(),updated_by=(select auth.uid()) where singleton and version=p_version;
  if not found then raise exception 'policy changed' using errcode='22023'; end if;
  insert into public.audit_events(actor_id,event_type,details) values((select auth.uid()),'retention.policy_changed',jsonb_build_object('attachment_days',p_attachment_days,'document_days',p_document_days,'expired_approval_days',p_approval_days,'rejected_days',p_rejected_days,'automatic',false,'reason',trim(p_reason)));
end $$;
