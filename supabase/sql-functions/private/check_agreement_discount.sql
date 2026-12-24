CREATE OR REPLACE FUNCTION private.check_agreement_discount() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_max integer;
begin
  if not (select private.is_operator()) or (select private.operator_can('admin')) then return new; end if;
  select agreement_max_discount_bps into v_max from public.platform_settings where singleton;
  if tg_table_name = 'agreement_proposals' then
    if new.discount_bps > v_max then raise exception 'discount above the allowed maximum' using errcode = '22023'; end if;
  elsif tg_op = 'INSERT' or new.discount_cents is distinct from old.discount_cents then
    if new.discount_cents::numeric * 10000 > v_max::numeric * new.late_charges_cents + 5000 then
      raise exception 'discount above the allowed maximum' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;
