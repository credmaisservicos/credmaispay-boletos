CREATE OR REPLACE FUNCTION private.contact_change_summary(p_cpf text, p_session_hash text DEFAULT NULL::text, p_actor uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(x.item order by x.created_at desc), '[]'::jsonb) from (
    select c.created_at, jsonb_build_object('id',c.id,'channel',c.channel,'target',
      case when c.new_value = '[anonimizado]' then c.new_value when c.channel = 'phone' then '•••• ' || right(c.new_value,4) else left(c.new_value,1) || '•••@' || split_part(c.new_value,'@',2) end,
      'status',c.status,'delivery',c.delivery,'expires_at',c.expires_at,'expired',c.expires_at <= now(),'created_at',c.created_at,'finished_at',c.finished_at,
      'requires_old',c.actor_id is null,'own',coalesce(c.session_hash = p_session_hash or c.actor_id = p_actor,false))
      || case when p_actor is not null then jsonb_build_object('actor_id',c.actor_id,'reason',c.reason,'verification_method',c.verification_method,'evidence_reference',c.evidence_reference) else '{}'::jsonb end as item
    from public.customer_contact_changes c where c.cpf = p_cpf and c.status <> 'authorized' order by c.created_at desc limit 10
  ) x;
$$;
