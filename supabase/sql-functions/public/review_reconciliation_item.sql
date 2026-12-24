CREATE OR REPLACE FUNCTION public.review_reconciliation_item(p_kind text, p_ref text, p_note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  raise exception 'use assisted reconciliation with evidence' using errcode = '22023';
end $$;
