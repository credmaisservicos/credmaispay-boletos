CREATE OR REPLACE FUNCTION public.set_cpf_credit_limit(p_cpf text, p_limit_cents bigint, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if v_cpf !~ '^\d{11}$' then raise exception 'invalid cpf' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('cpf-credit:'||v_cpf,0));
  if p_limit_cents is null then
    delete from public.cpf_credit_limits where cpf = v_cpf;
  else
    if p_limit_cents < 0 or p_limit_cents > 100000000 then raise exception 'invalid limit' using errcode = '22023'; end if;
    insert into public.cpf_credit_limits (cpf, limit_cents, reason, set_by) values (v_cpf, p_limit_cents, nullif(trim(coalesce(p_reason, '')), ''), (select auth.uid()))
    on conflict (cpf) do update set limit_cents = excluded.limit_cents, reason = excluded.reason, set_by = excluded.set_by, set_at = now();
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'credit_limit.changed', jsonb_build_object('cpf_end', right(v_cpf, 4), 'limit_cents', p_limit_cents));
end; $_$;
