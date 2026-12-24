CREATE OR REPLACE FUNCTION private.mark_entry_paid_before_dual(p_sale_id uuid, p_paid_on date, p_note text, p_reservation_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_sale public.sales; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator finance access required' using errcode='42501'; end if;
  if not private.manual_writeoff_authorized(p_reservation_id,'entry',p_sale_id,p_paid_on,null) then
    raise exception 'write-off authorization required' using errcode='28000'; end if;
  if p_paid_on is null or p_paid_on>v_today or p_paid_on<v_today-365 or length(coalesce(p_note,''))>300 then raise exception 'invalid payment date or note' using errcode='22023'; end if;
  select * into v_sale from public.sales where id=p_sale_id for update;
  if not found or v_sale.entry_status<>'pending' then raise exception 'entry is not pending' using errcode='22023'; end if;
  if not exists(select 1 from public.sale_payment_creations where sale_id=p_sale_id and installment_id is null
    and reservation_id=p_reservation_id and kind='manual_writeoff' and expires_at>now()) then raise exception 'write-off reservation required' using errcode='22023'; end if;
  perform private.settle_entry(v_sale.id,(p_paid_on+time '12:00') at time zone 'America/Sao_Paulo','entry.paid_manual',(select auth.uid()),
    jsonb_build_object('method','manual','paid_on',p_paid_on,'note',nullif(trim(p_note),'')));
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
end;
$$;
