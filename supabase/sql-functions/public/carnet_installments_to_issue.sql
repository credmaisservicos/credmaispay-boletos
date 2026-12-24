CREATE OR REPLACE FUNCTION public.carnet_installments_to_issue(p_today date, p_limit integer DEFAULT 24) RETURNS TABLE(installment_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select candidate.installment_id from private.carnet_boleto_candidates candidate
  order by candidate.due_on, candidate.installment_number
  limit least(greatest(coalesce(p_limit, 24), 1), 100);
$$;
