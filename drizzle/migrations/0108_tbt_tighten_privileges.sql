
revoke all on public.tbt_role_grants, public.tbt_settings, public.tbt_ideas, public.tbt_talks, public.tbt_talk_versions, public.tbt_talk_translations, public.tbt_plan_slots, public.tbt_law_items, public.tbt_standard, public.tbt_sessions, public.tbt_signatures, public.tbt_ai_runs, public.tbt_talk_history, public.tbt_bank, public.tbt_signing_progress, public.tbt_gaps from anon;
revoke all on public.tbt_signatures, public.tbt_ai_runs, public.tbt_talk_history, public.tbt_bank, public.tbt_signing_progress, public.tbt_gaps from authenticated;
grant select, insert on public.tbt_signatures to authenticated;
grant select on public.tbt_ai_runs, public.tbt_talk_history, public.tbt_bank, public.tbt_signing_progress, public.tbt_gaps to authenticated;
revoke all on sequence public.tbt_talk_number_seq from anon;
