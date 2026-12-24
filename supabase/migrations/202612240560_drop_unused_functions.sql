-- Functions nothing calls anymore: no app code, no other function, policy, trigger, view or cron job (checked in
-- production through pg_depend and pg_proc on 24/12/2026). audit_bureau_consultation_access was replaced by
-- audit_bureau_consultation_access_v2, which keeps the same access check.
drop function if exists private.installment_principal_cents(uuid);
drop function if exists private.invalidate_manual_payment_pix_unchecked(uuid);
drop function if exists private.network_product_key(uuid);
drop function if exists private.plan_store_customer_import_with_observation(uuid, jsonb, text);
drop function if exists private.plan_store_customer_import(uuid, jsonb, text);
drop function if exists private.store_billing_start(timestamp with time zone, integer);
drop function if exists private.store_data_event_visible(uuid, uuid, text, text);
drop function if exists private.store_modules_access();
drop function if exists public.audit_bureau_consultation_access(uuid);
