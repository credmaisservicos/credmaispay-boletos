CREATE OR REPLACE FUNCTION public.agreement_installments_to_issue(p_today date, p_limit integer DEFAULT 24) RETURNS TABLE(agreement_installment_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select candidate.agreement_installment_id from private.agreement_boleto_candidates candidate
  order by candidate.due_on, candidate.number
  limit least(greatest(coalesce(p_limit, 24), 1), 100);
$$;
