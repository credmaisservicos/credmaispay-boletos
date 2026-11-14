-- How a statement was read: native PDF text (no images sent) or the vision read of pages/photos.
alter table public.application_statement_runs
  add column source text check (source is null or source in ('pdf_text', 'vision'));
