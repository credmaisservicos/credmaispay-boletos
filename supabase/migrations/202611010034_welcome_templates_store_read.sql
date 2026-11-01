-- Stores read the welcome texts (sent with the customer link when the store completes a sale).
create policy message_templates_store_welcome_read on public.message_templates for select to authenticated
  using (key in ('email_welcome', 'whatsapp_welcome') and (select private.current_store_id()) is not null);
