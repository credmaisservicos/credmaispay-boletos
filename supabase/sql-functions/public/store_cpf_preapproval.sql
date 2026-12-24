CREATE OR REPLACE FUNCTION public.store_cpf_preapproval(p_cpf text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid := (select private.current_store_id());
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) and not (select private.store_can('clientes_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if not private.valid_cpf(v_cpf) then return null; end if;
  if (select count(*) from public.audit_events where actor_id = (select auth.uid()) and event_type = 'cpf.preapproval_lookup' and created_at > now() - interval '1 hour') >= 120 then
    return null;
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'cpf.preapproval_lookup', jsonb_build_object('cpf_end', right(v_cpf, 4)));
  return (select jsonb_build_object('amount_cents', p.amount_cents, 'max_installments', p.max_installments, 'valid_until', p.valid_until)
    from public.cpf_preapprovals p where p.cpf = v_cpf and p.revoked_at is null and p.valid_until >= v_today);
end; $$;
