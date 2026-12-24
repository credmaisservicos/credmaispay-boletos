CREATE OR REPLACE FUNCTION public.request_customer_duplicate_review(p_customer_id uuid, p_other_id uuid, p_reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid());
  v_a uuid:=least(p_customer_id,p_other_id); v_b uuid:=greatest(p_customer_id,p_other_id);
  v_ticket uuid;
begin
  if v_store is null or not (select private.store_can('clientes_ler') and private.store_can('clientes_editar')
    and private.store_can('suporte_ler') and private.store_can('suporte_editar')) then
    raise exception 'customer duplicate review denied' using errcode='42501';
  end if;
  if p_customer_id is null or p_other_id is null or v_a=v_b or p_reason is null or p_reason not in ('nome','contato','cadastro') then
    raise exception 'invalid duplicate review selection' using errcode='22023';
  end if;
  if (select count(*) from (
    select c.id from public.customers c where c.store_id=v_store and c.id in (v_a,v_b)
      and c.full_name<>'Titular anonimizado' and private.crm_can_customer(c.id) order by c.id for key share
  ) customers)<>2 then raise exception 'customer duplicate review denied' using errcode='42501'; end if;

  perform pg_advisory_xact_lock(hashtextextended('customer-duplicate-review:'||v_store::text||':'||v_a::text||':'||v_b::text,0));
  select ticket_id into v_ticket from private.customer_duplicate_review_requests where store_id=v_store and customer_a=v_a and customer_b=v_b;
  if found then return jsonb_build_object('ticket_id',v_ticket,'opened',false); end if;

  v_ticket:=public.open_support_ticket('Revisão de cadastros duplicados',
    'A loja solicitou a conferência de dois cadastros possivelmente duplicados. A equipe de análise pode abrir as fichas ligadas a este chamado.',null,v_store);
  insert into private.customer_duplicate_review_requests(ticket_id,store_id,customer_a,customer_b,reason)
  values(v_ticket,v_store,v_a,v_b,p_reason);
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'customer.duplicate_review_requested',jsonb_build_object('ticket_id',v_ticket,'customer_ids',array[v_a,v_b],'reason',p_reason));
  return jsonb_build_object('ticket_id',v_ticket,'opened',true);
end;
$$;
