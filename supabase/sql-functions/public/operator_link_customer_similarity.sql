CREATE OR REPLACE FUNCTION public.operator_link_customer_similarity(p_group_id uuid, p_customer_id uuid, p_other_customer_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_group record; v_first text; v_second text;
begin
  if not (select private.operator_can('credit')) then raise exception 'credit permission required' using errcode='42501'; end if;
  select * into v_group from private.customer_similarity_ready_groups where id=p_group_id and dismissed_at is null;
  if not found or p_customer_id is not distinct from p_other_customer_id then return false; end if;
  select max(c.cpf) filter(where c.id=p_customer_id),max(c.cpf) filter(where c.id=p_other_customer_id) into v_first,v_second
  from public.customers c join private.customer_similarity_signals s on s.customer_id=c.id and s.reason=v_group.reason and s.digest=v_group.digest
  where c.id in(p_customer_id,p_other_customer_id) and c.archived_at is null and c.full_name<>'Titular anonimizado';
  if v_first is null or v_second is null or v_first=v_second then return false; end if;
  insert into public.cpf_identity_links(cpf_a,cpf_b,created_by,reason)
  values(least(v_first,v_second),greatest(v_first,v_second),(select auth.uid()),'Documentos conferidos após sinal de cadastro parecido');
  insert into public.audit_events(actor_id,event_type,details)
  values((select auth.uid()),'customers.similar_linked',jsonb_build_object('group_id',p_group_id,'customer_id',p_customer_id,'other_customer_id',p_other_customer_id));
  return true;
end $$;
