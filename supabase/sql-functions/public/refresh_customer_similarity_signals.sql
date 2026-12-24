CREATE OR REPLACE FUNCTION public.refresh_customer_similarity_signals(p_limit integer DEFAULT 100) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_ids uuid[]; v_previous jsonb;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('customer-similarity-refresh',0)) then return 0; end if;
  select array_agg(q.customer_id) into v_ids from (
    select c.customer_id from private.customer_similarity_refresh_queue c order by c.queued_at,c.customer_id
    limit least(greatest(coalesce(p_limit,100),1),200) for update skip locked
  ) q;
  if v_ids is null then return 0; end if;
  select coalesce(jsonb_agg(distinct jsonb_build_object('reason',s.reason,'digest',encode(s.digest,'hex'))),'[]'::jsonb) into v_previous
  from private.customer_similarity_signals s where s.customer_id=any(v_ids);
  delete from private.customer_similarity_signals s where s.customer_id=any(v_ids);

  insert into private.customer_similarity_signals(customer_id,reason,digest)
  select c.id,v.reason,private.customer_similarity_digest(v.reason,v.value)
  from public.customers c join public.stores st on st.id=c.store_id and st.slug not like 'loja-teste-qa-%'
  cross join lateral (select private.customer_similarity_phone(c.phone) as phone,lower(trim(c.email)) as email,
    regexp_replace(coalesce(c.postal_code,''),'\D','','g') as cep,upper(regexp_replace(coalesce(c.address_number,''),'[[:space:]]','','g')) as number) n
  cross join lateral (values
    ('telefone',case when n.phone ~ '^[1-9][0-9]{9,10}$' then n.phone end),
    ('email',case when n.email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' and n.email !~ '\.invalid$' then n.email end),
    ('endereco',case when n.cep ~ '^[0-9]{8}$' and n.cep<>'00000000' and n.number ~ '^[0-9]{1,8}[A-Z]?$' and n.number !~ '^0+[A-Z]?$' then n.cep||':'||n.number end),
    ('nome',case when c.birth_date is not null then regexp_replace(lower(btrim(c.full_name)),'[[:space:]]+',' ','g')||' · '||c.birth_date::text end)
  ) v(reason,value)
  where c.id=any(v_ids) and c.archived_at is null and c.full_name<>'Titular anonimizado' and v.value is not null;

  -- Recount only affected digest groups. Matching rows of the same CPF do not create a signal.
  with touched as materialized (
    select j.reason,decode(j.digest,'hex') as digest from jsonb_to_recordset(v_previous) j(reason text,digest text)
    union select s.reason,s.digest from private.customer_similarity_signals s where s.customer_id=any(v_ids)
  ), counts as materialized (
    select t.reason,t.digest,count(distinct c.cpf)::integer as people,
      private.customer_similarity_digest('members',string_agg(distinct c.cpf,':' order by c.cpf)) as people_proof
    from touched t left join private.customer_similarity_signals s on s.reason=t.reason and s.digest=t.digest
    left join public.customers c on c.id=s.customer_id and c.archived_at is null and c.full_name<>'Titular anonimizado'
    group by t.reason,t.digest
  ), upserted as (
    insert into private.customer_similarity_groups as g(reason,digest,people,people_proof)
    select x.reason,x.digest,x.people,x.people_proof from counts x where x.people>=2
    on conflict(reason,digest) do update set people=excluded.people,people_proof=excluded.people_proof,revision=gen_random_uuid()
      where g.people_proof is distinct from excluded.people_proof
  )
  delete from private.customer_similarity_groups g using counts x where g.reason=x.reason and g.digest=x.digest and x.people<2;

  delete from private.customer_similarity_refresh_queue q where q.customer_id=any(v_ids);
  return cardinality(v_ids);
end $_$;
