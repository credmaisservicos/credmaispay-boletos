CREATE OR REPLACE FUNCTION private.charge_target_sale(p_reference text) RETURNS uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_match text[] := regexp_match(p_reference, '^(installment|agreement_installment|entry|payoff|bundle|pix-auto-entry):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$');
  v_id uuid;
begin
  if v_match is null then return null; end if;
  v_id := v_match[2]::uuid;
  if v_match[1] = 'installment' then
    return (select i.sale_id from public.installments i where i.id = v_id);
  elsif v_match[1] = 'agreement_installment' then
    return (select a.sale_id from public.agreement_installments i
      join public.agreements a on a.id = i.agreement_id and a.store_id = i.store_id where i.id = v_id);
  end if;
  return v_id;
end;
$_$;
