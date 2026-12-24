CREATE OR REPLACE FUNCTION private.create_store_credit_topup(p_amount_cents bigint) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id()); v_id uuid;
begin
  if v_store is null or not (select private.store_can('consultas_recarregar')) then raise exception 'store access required' using errcode = '42501'; end if;
  if p_amount_cents is null or p_amount_cents not between 5000 and 1000000 then raise exception 'valor_invalido' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_store::text||':topup:'||p_amount_cents,0));
  select t.id into v_id from public.store_credit_topups t
  where t.store_id=v_store and t.amount_cents=p_amount_cents and t.status='open'
    and (t.charge_expires_at>now() or (t.charge_id is null and
      (t.created_at>=now()-interval '2 minutes' or exists(
        select 1 from public.asaas_operations o where o.store_id=v_store and o.kind='charge'
          and o.target_reference='topup:'||t.id and o.state in ('creating','created','needs_review')
      ))))
  order by t.created_at desc,t.id limit 1;
  if found then return v_id; end if;
  insert into public.store_credit_topups (store_id, amount_cents, created_by) values (v_store, p_amount_cents, (select auth.uid()))
  returning id into v_id;
  return v_id;
end; $$;
