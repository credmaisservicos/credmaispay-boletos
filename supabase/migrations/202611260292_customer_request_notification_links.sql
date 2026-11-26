-- Carry the request that was just created. Notifications for existing requests keep their history.
do $migration$
declare
  v_definition text;
  v_before text;
begin
  v_definition := pg_get_functiondef('public.customer_create_request(text,text,uuid,text)'::regprocedure);
  v_before := $fragment$jsonb_build_object('kind', p_kind, 'name', v_name)$fragment$;
  if strpos(v_definition, v_before) = 0 then raise exception 'customer request notification payload not found'; end if;
  execute replace(v_definition, v_before,
    $fragment$jsonb_build_object('kind', p_kind, 'name', v_name, 'request_id', v_id)$fragment$);

  v_definition := pg_get_functiondef('public.complete_customer_payment_proof(uuid,text,jsonb,jsonb)'::regprocedure);
  v_before := $fragment$jsonb_build_object('kind', 'comprovante', 'name', v_name)$fragment$;
  if strpos(v_definition, v_before) = 0 then raise exception 'payment proof notification payload not found'; end if;
  execute replace(v_definition, v_before,
    $fragment$jsonb_build_object('kind', 'comprovante', 'name', v_name, 'request_id', v_request_id)$fragment$);
end
$migration$;
