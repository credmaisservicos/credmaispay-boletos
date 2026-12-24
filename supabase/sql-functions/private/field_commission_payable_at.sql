CREATE OR REPLACE FUNCTION private.field_commission_payable_at(p_sale_id uuid) RETURNS timestamp with time zone
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select case
    when ps.field_commission_trigger='accepted' or (ps.field_commission_trigger='entry_paid' and s.entry_cents=0)
      then c.accepted_at
    when ps.field_commission_trigger='entry_paid' and s.entry_status='paid' and s.entry_paid_at is not null
      then greatest(c.accepted_at,s.entry_paid_at)
    when ps.field_commission_trigger='first_installment' and i.status='paid'
      and i.paid_at is not null and i.paid_amount_cents>0 and i.paid_method is distinct from 'loss'
      then greatest(c.accepted_at,i.paid_at)
  end + make_interval(days=>ps.field_commission_delay_days)
  from public.sales s join public.sale_contracts c on c.sale_id=s.id and c.status='accepted'
  left join public.installments i on i.sale_id=s.id and i.installment_number=1
  cross join public.platform_settings ps
  where ps.singleton and s.id=p_sale_id and s.status in ('active','paid') and c.accepted_at is not null;
$$;
