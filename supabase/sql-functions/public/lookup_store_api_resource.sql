CREATE OR REPLACE FUNCTION public.lookup_store_api_resource(p_key_id uuid, p_resource text, p_lookup text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_store uuid;
begin
  if p_resource='clientes' then
    v_store:=private.store_api_read_unit(p_key_id,'clientes:ler');
    if p_lookup is null or p_lookup !~ '^[0-9]{11}$' or not private.valid_cpf(p_lookup) then raise exception 'invalid CPF' using errcode='22023'; end if;
    return (select jsonb_build_object('id',c.id,'full_name',c.full_name,'phone',c.phone,
      'email',private.usable_customer_email(c.email),'updated_at',c.updated_at)
      from public.customers c where c.store_id=v_store and c.cpf=p_lookup and c.archived_at is null);
  elsif p_resource='solicitacoes' then
    v_store:=private.store_api_read_unit(p_key_id,'solicitacoes:ler');
    if p_lookup is null or p_lookup !~ '^[A-Za-z0-9-]{1,64}$' then raise exception 'invalid protocol' using errcode='22023'; end if;
    return (select jsonb_build_object('protocol',a.protocol,'status',a.status,'submitted_at',a.submitted_at,'updated_at',a.updated_at)
      from public.applications a where a.store_id=v_store and a.protocol=upper(p_lookup) and a.submitted_at is not null
      and a.archived_at is null and a.discarded_at is null);
  end if;
  raise exception 'invalid API resource' using errcode='22023';
end;
$_$;
