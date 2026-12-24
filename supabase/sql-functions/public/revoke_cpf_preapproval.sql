CREATE OR REPLACE FUNCTION public.revoke_cpf_preapproval(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  update public.cpf_preapprovals set revoked_at = now(), revoked_by = (select auth.uid()) where id = p_id and revoked_at is null returning cpf into v_cpf;
  if v_cpf is null then raise exception 'preapproval not found' using errcode = '22023'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'preapproval.revoked', jsonb_build_object('preapproval_id', p_id, 'cpf_end', right(v_cpf, 4)));
end; $$;
