alter table public.tbt_talks add column if not exists edit_locked boolean not null default false;

create or replace function public.tbt_guard_version()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
declare uid uuid := auth.uid();
begin
  if current_user not in ('authenticated','anon','service_role') then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.approved_at is not null then raise exception 'Approved versions cannot be deleted'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    new.approved_at := null;
    new.approved_by := null;
    return new;
  end if;
  if new.talk_id is distinct from old.talk_id or new.version_no is distinct from old.version_no then
    raise exception 'A version cannot be moved or renumbered';
  end if;
  if old.approved_at is not null then
    -- Locking a live talk is optional: an unlocked, unsigned current version can be corrected in place.
    if new.approved_at is distinct from old.approved_at or new.approved_by is distinct from old.approved_by
       or new.unverified_accepted_note is distinct from old.unverified_accepted_note then
      raise exception 'The approval record of a version cannot be changed';
    end if;
    if uid is null or not public.tbt_can_author(uid) then
      raise exception 'Only a Toolbox Talks author can edit a live talk';
    end if;
    if not exists (select 1 from public.tbt_talks t where t.id = old.talk_id and t.current_version_id = old.id and not t.edit_locked) then
      raise exception 'This talk is locked. Unlock it, or create a new version, to make changes';
    end if;
    if exists (select 1 from public.tbt_signatures s where s.version_id = old.id) then
      raise exception 'This version has already been signed. Create a new version to change its wording';
    end if;
    if new.why is distinct from old.why or new.key_hazards is distinct from old.key_hazards
       or new.expectations is distinct from old.expectations or new.key_messages is distinct from old.key_messages
       or new.discussion_questions is distinct from old.discussion_questions then
      -- Saved translations no longer match the English wording.
      delete from public.tbt_talk_translations where version_id = old.id;
    end if;
    return new;
  end if;
  if new.approved_at is not null or new.approved_by is not null then
    if uid is null or not public.tbt_can_approve(uid) then
      raise exception 'Only a named approver can approve a version';
    end if;
    if cardinality(new.key_messages) <> 5 or cardinality(new.discussion_questions) <> 5 then
      raise exception 'A talk needs exactly 5 key messages and 5 discussion questions before approval';
    end if;
    if nullif(btrim(coalesce(new.unverified_accepted_note, '')), '') is null and exists (
      select 1 from jsonb_array_elements(new.sources) s where (s ->> 'verified') is distinct from 'true'
    ) then
      raise exception 'Some facts are unverified. Verify them, or accept them with a note, before approval';
    end if;
    new.approved_by := uid;
    new.approved_at := now();
  end if;
  return new;
end $function$;

create or replace function public.tbt_log_history()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if tg_table_name = 'tbt_talks' then
    if tg_op = 'INSERT' then
      insert into public.tbt_talk_history (talk_id, version_id, event, to_status) values (new.id, new.current_version_id, 'created', new.status::text);
    else
      if new.status is distinct from old.status then
        insert into public.tbt_talk_history (talk_id, version_id, event, from_status, to_status) values (new.id, new.current_version_id, 'status_changed', old.status::text, new.status::text);
      end if;
      if new.edit_locked is distinct from old.edit_locked then
        insert into public.tbt_talk_history (talk_id, version_id, event, note) values (new.id, new.current_version_id, case when new.edit_locked then 'edit_locked' else 'edit_unlocked' end, case when new.edit_locked then 'Locked for editing' else 'Unlocked for editing' end);
      end if;
    end if;
  elsif tg_table_name = 'tbt_talk_versions' then
    if tg_op = 'INSERT' then
      insert into public.tbt_talk_history (talk_id, version_id, event, note) values (new.talk_id, new.id, 'version_created', 'v' || new.version_no || coalesce(' — ' || nullif(btrim(new.change_note), ''), ''));
    elsif old.approved_at is null and new.approved_at is not null then
      insert into public.tbt_talk_history (talk_id, version_id, event, note) values (new.talk_id, new.id, 'version_approved', 'v' || new.version_no || coalesce(' — unverified facts accepted: ' || nullif(btrim(new.unverified_accepted_note), ''), ''));
    elsif old.approved_at is not null and (new.why is distinct from old.why or new.key_hazards is distinct from old.key_hazards
       or new.expectations is distinct from old.expectations or new.key_messages is distinct from old.key_messages
       or new.discussion_questions is distinct from old.discussion_questions) then
      insert into public.tbt_talk_history (talk_id, version_id, event, note) values (new.talk_id, new.id, 'live_wording_edited', 'v' || new.version_no || ' wording edited while live (unlocked, no sign-offs)');
    end if;
  elsif tg_table_name = 'tbt_talk_translations' then
    if tg_op = 'INSERT' or new.status is distinct from old.status then
      insert into public.tbt_talk_history (talk_id, version_id, event, from_status, to_status, note)
      select v.talk_id, v.id, 'translation_status', case when tg_op = 'UPDATE' then old.status::text end, new.status::text, new.language::text
      from public.tbt_talk_versions v where v.id = new.version_id;
    end if;
  end if;
  return new;
end $function$;