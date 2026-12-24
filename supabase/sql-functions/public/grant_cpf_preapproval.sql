CREATE OR REPLACE FUNCTION public.grant_cpf_preapproval(p_cpf text, p_amount_cents bigint, p_max_installments integer, p_valid_until date, p_note text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_id uuid;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not private.valid_cpf(v_cpf) then raise exception 'invalid cpf' using errcode = '22023'; end if;
  if p_amount_cents is null or p_amount_cents not between 100 and 100000000 then raise exception 'invalid amount' using errcode = '22023'; end if;
  if p_max_installments is not null and p_max_installments not between 1 and 24 then raise exception 'invalid installments' using errcode = '22023'; end if;
  if p_valid_until is null or p_valid_until < v_today or p_valid_until > v_today + 366 then raise exception 'invalid validity' using errcode = '22023'; end if;
  if length(coalesce(p_note, '')) > 300 then raise exception 'invalid note' using errcode = '22023'; end if;
  update public.cpf_preapprovals set revoked_at = now(), revoked_by = (select auth.uid()) where cpf = v_cpf and revoked_at is null;
  insert into public.cpf_preapprovals (cpf, amount_cents, max_installments, valid_until, note, created_by)
  values (v_cpf, p_amount_cents, p_max_installments, p_valid_until, nullif(trim(coalesce(p_note, '')), ''), (select auth.uid()))
  returning id into v_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'preapproval.granted', jsonb_build_object('preapproval_id', v_id, 'cpf_end', right(v_cpf, 4), 'amount_cents', p_amount_cents,
    'max_installments', p_max_installments, 'valid_until', p_valid_until));
  return v_id;
end; $$;
