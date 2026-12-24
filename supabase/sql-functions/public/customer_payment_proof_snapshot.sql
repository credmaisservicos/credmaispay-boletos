CREATE OR REPLACE FUNCTION public.customer_payment_proof_snapshot(p_reservation_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_claim public.sale_payment_creations;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_claim from public.sale_payment_creations where reservation_id = p_reservation_id and kind = 'payment_proof' and expires_at > now();
  if not found then raise exception 'payment proof reservation expired' using errcode = '22023'; end if;
  return jsonb_build_object('charge_ids', coalesce(v_claim.proof_charge_ids, '[]'::jsonb),
    'authorizations', coalesce(v_claim.proof_authorizations, '[]'::jsonb));
end; $$;
