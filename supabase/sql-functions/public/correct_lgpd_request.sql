CREATE OR REPLACE FUNCTION public.correct_lgpd_request(p_id uuid, p_kind text, p_channel text, p_note text, p_reason text, p_reopen boolean, p_cpf text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_row public.lgpd_requests;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_row from public.lgpd_requests where id = p_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0002'; end if;
  if p_reopen and v_row.status = 'open' then raise exception 'already open' using errcode = '22023'; end if;
  -- A customer-authored request is an original document; only operator registration fields can change.
  if not p_reopen and v_row.source = 'cliente' then raise exception 'customer request is immutable' using errcode = '22023'; end if;
  if p_cpf is not null and (p_cpf !~ '^[0-9]{11}$' or not private.valid_cpf(p_cpf)) then raise exception 'invalid cpf' using errcode = '22023'; end if;
  perform set_config('app.admin_management_reason', trim(p_reason), true);
  if p_reopen then
    update public.lgpd_requests set status = 'open', resolved_at = null where id = p_id;
  else
    update public.lgpd_requests set cpf = coalesce(p_cpf, cpf), kind = p_kind, channel = nullif(trim(p_channel), ''), note = nullif(trim(p_note), '') where id = p_id;
  end if;
end; $_$;
