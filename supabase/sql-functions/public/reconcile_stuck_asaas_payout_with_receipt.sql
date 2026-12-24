CREATE OR REPLACE FUNCTION public.reconcile_stuck_asaas_payout_with_receipt(p_payout_id uuid, p_operation uuid, p_creator uuid, p_started_at timestamp with time zone, p_environment text, p_remote_id text, p_outcome text, p_actor uuid, p_note text, p_pix_end_to_end_id text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_status text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_outcome is distinct from 'completed' or coalesce(p_pix_end_to_end_id,'') !~ '^E[0-9A-Za-z]{31}$' then
    raise exception 'confirmed Pix transfer identifier required' using errcode='22023';
  end if;
  v_status:=public.reconcile_stuck_asaas_payout(p_payout_id,p_operation,p_creator,p_started_at,p_environment,p_remote_id,p_outcome,p_actor,p_note);
  if v_status='completed' then
    update public.asaas_operations set pix_end_to_end_id=p_pix_end_to_end_id
    where id=p_operation and creator=p_creator and environment=p_environment and remote_id=p_remote_id and kind='transfer' and state='created';
    if not found then raise exception 'confirmed transfer changed' using errcode='22023'; end if;
  end if;
  return v_status;
end;
$_$;
