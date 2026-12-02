create or replace function public.tbt_guard_translation()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  if tg_op = 'UPDATE' and (new.version_id is distinct from old.version_id or new.language is distinct from old.language) then
    raise exception 'A translation cannot be moved to another version or language';
  end if;
  -- Translations have no review step: a saved translation is usable straight away.
  new.status := 'approved';
  new.reviewer_id := null;
  new.reviewed_at := null;
  return new;
end $function$;

alter table public.tbt_talk_translations alter column status set default 'approved';

drop policy if exists "Authors delete translations" on public.tbt_talk_translations;
create policy "Authors delete translations" on public.tbt_talk_translations
  for delete to authenticated
  using ((select public.tbt_can_author((select auth.uid()))));

update public.tbt_talk_translations set status = 'approved' where status <> 'approved';