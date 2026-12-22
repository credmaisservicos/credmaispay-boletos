-- private.customer_session_cpf updates customer_sessions.last_seen_at. PostgREST runs STABLE functions in a
-- read-only transaction, so every STABLE caller failed with 25006 (customer face capture info, customer Pix).
alter function public.customer_contract_face_capture_info(text, uuid) volatile;
alter function public.customer_boleto_pix(text, uuid, integer, boolean, text) volatile;
alter function private.customer_agreement_pix_target_before_contract_consent(text, uuid, integer) volatile;
alter function private.customer_agreement_pix_target_before_manual_boleto(text, uuid, integer) volatile;

notify pgrst, 'reload schema';
