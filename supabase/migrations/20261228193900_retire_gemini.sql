-- Preserve historical usage and model IDs while removing Gemini from active choices.
begin;
update public.ai_model_catalog set is_active = false
where provider_name = 'gemini' and is_active;
update public.ai_providers set is_active = false, updated_at = now()
where name = 'gemini' and is_active;
commit;
