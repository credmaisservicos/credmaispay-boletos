-- Existing definer functions keep their owners when the release is applied by supabase_admin.
-- Permit their postgres-owned callers to reach the new helpers without granting more access to app roles.
grant execute on function
  private.account_store_units(uuid),
  private.valid_staff_permissions(jsonb),
  private.staff_can(text, text, jsonb, boolean, text),
  private.unit_can_upload_application(text, text),
  private.store_module_access(text),
  private.pre_application_visible(uuid),
  private.store_support_ticket_visible(uuid),
  private.staff_state_after_account_status(uuid, text, boolean),
  public.store_team_is_centralized(uuid)
to postgres;
