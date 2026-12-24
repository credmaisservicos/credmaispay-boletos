CREATE OR REPLACE FUNCTION private.sales_cancel_field_commission() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.field_commissions; v_policy text;
begin
  update public.field_commissions set status='cancelled' where sale_id=new.id and status='pending';
  select field_commission_cancellation into v_policy from public.platform_settings where singleton;
  for v_row in update public.field_commissions set recovery_status=coalesce(v_policy,'review')
    where sale_id=new.id and status='paid' and recovery_status is null returning *
  loop
    insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
    values(new.store_id,new.application_id,(select auth.uid()),'field.commission_after_sale_cancellation',
      jsonb_build_object('commission_id',v_row.id,'status',v_row.recovery_status,'amount_cents',v_row.amount_cents));
  end loop;
  return new;
end;
$$;
