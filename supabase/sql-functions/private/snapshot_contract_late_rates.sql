CREATE OR REPLACE FUNCTION private.snapshot_contract_late_rates() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.accepted_sha256=new.body_sha256 and new.body_sha256=encode(extensions.digest(new.body,'sha256'),'hex') then
    update public.sales s set late_fee_bps=r.fee_bps,late_interest_monthly_bps=r.interest_bps
    from private.contract_late_rates(new.body) r where s.id=new.sale_id and s.late_fee_bps is null;
  end if;
  return null;
end;
$$;
