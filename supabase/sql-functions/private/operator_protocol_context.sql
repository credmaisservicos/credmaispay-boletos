CREATE OR REPLACE FUNCTION private.operator_protocol_context(p_kind text, p_id uuid) RETURNS TABLE(application_id uuid, sale_id uuid)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
 if auth.uid() is null or not private.is_operator() then raise exception 'operator required' using errcode='42501';end if;
 if p_kind='' and p_id is null then return query select null::uuid,null::uuid;return;end if;
 if p_kind is null or p_kind not in('atendimento','pos-venda') or p_id is null then raise exception 'invalid protocol' using errcode='22023';end if;
 if p_kind='atendimento' then
  return query select s.application_id,r.sale_id from public.customer_requests r left join public.sales s on s.id=r.sale_id where r.id=p_id;
 else
  return query select s.application_id,e.sale_id from public.store_aftersale_events e join public.sales s on s.id=e.sale_id where e.id=p_id;
 end if;
 if not found then raise exception 'protocol not found' using errcode='P0002';end if;
end$$;
