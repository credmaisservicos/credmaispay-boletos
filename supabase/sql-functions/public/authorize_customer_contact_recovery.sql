CREATE OR REPLACE FUNCTION public.authorize_customer_contact_recovery(p_customer_id uuid, p_reason text, p_method text, p_evidence text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v public.customers; v_id uuid;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  select * into v from public.customers where id = p_customer_id and private.crm_can_customer(id);
  if not found then raise exception 'customer access denied' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason,''))) not between 10 and 1000 or length(trim(coalesce(p_evidence,''))) not between 10 and 500
    or coalesce(p_method,'') not in ('documento_presencial','video_documento','atendimento_documentado') then raise exception 'identity verification required' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v.cpf,0));
  if (select count(*) from public.customer_contact_changes where cpf = v.cpf and created_at > now() - interval '1 hour') >= 10 then return null; end if;
  insert into public.customer_contact_changes(cpf,customer_id,actor_id,reason,verification_method,evidence_reference)
    values(v.cpf,v.id,(select auth.uid()),trim(p_reason),p_method,trim(p_evidence)) returning id into v_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v.store_id,(select auth.uid()),'customer.contact_recovery_authorized',jsonb_build_object('change_id',v_id,'customer_id',v.id,'verification_method',p_method));
  return v_id;
end; $$;
