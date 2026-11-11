-- platform_settings is readable column by column; the administrator address joins the carnet contact.
grant select (beneficiary_address) on public.platform_settings to authenticated;
notify pgrst, 'reload schema';
