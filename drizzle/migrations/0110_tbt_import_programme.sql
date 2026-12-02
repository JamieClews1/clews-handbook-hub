create or replace function public.tbt_import_programme(_payload jsonb, _approver uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t jsonb; i jsonb; s jsonb; l jsonb; tr jsonb; c jsonb; sess uuid; result jsonb;
begin
  if not public.tbt_is_admin(_approver) then raise exception 'Only the Toolbox Talks admin can copy the records'; end if;
  if exists (select 1 from public.tbt_talks) or exists (select 1 from public.tbt_ideas) then
    raise exception 'The records have already been copied';
  end if;

  for i in select * from jsonb_array_elements(_payload -> 'ideas') loop
    insert into public.tbt_ideas (id, code, audience, topic, area, covers, why_now, pairs_with_code, priority, format, format_reason, planned_month, status)
    values ((i ->> 'id')::uuid, i ->> 'code', (i ->> 'audience')::public.tbt_idea_audience, i ->> 'topic', i ->> 'area', i ->> 'covers', i ->> 'why_now',
            i ->> 'pairs_with_code', (i ->> 'priority')::public.tbt_priority, (i ->> 'format')::public.tbt_audience_format, i ->> 'format_reason',
            (i ->> 'planned_month')::date, (i ->> 'status')::public.tbt_idea_status);
  end loop;

  for t in select * from jsonb_array_elements(_payload -> 'talks') loop
    c := t -> 'content';
    insert into public.tbt_talks (id, number, title, audience_format, audience_groups, mandatory, status, owner_id, approver_id, source_idea_id, area, season_tags, duration_minutes)
    values ((t ->> 'id')::uuid, (t ->> 'number')::int, t ->> 'title', (t ->> 'audience_format')::public.tbt_audience_format,
            array(select jsonb_array_elements_text(t -> 'audience_groups')), (t ->> 'mandatory')::boolean, 'drafting', _approver, _approver,
            (t ->> 'source_idea_id')::uuid, t ->> 'area', array(select jsonb_array_elements_text(t -> 'season_tags')), 15);
    insert into public.tbt_talk_versions (id, talk_id, version_no, why, key_hazards, expectations, key_messages, discussion_questions, standard_check, author_type,
                                          approved_by, approved_at, unverified_accepted_note, change_note)
    values ((t ->> 'version_id')::uuid, (t ->> 'id')::uuid, 1, c ->> 'why', array(select jsonb_array_elements_text(c -> 'key_hazards')), c -> 'expectations',
            array(select jsonb_array_elements_text(c -> 'key_messages')), array(select jsonb_array_elements_text(c -> 'discussion_questions')),
            t -> 'review', (t ->> 'author_type')::public.tbt_author_type,
            case when t ->> 'approved_at' is not null then _approver end, (t ->> 'approved_at')::timestamptz,
            case when t ->> 'approved_at' is not null then 'Published on the earlier Toolbox Talks page before the fact check existed' end,
            t ->> 'change_note');
    update public.tbt_talks set current_version_id = (t ->> 'version_id')::uuid, status = (t ->> 'status')::public.tbt_talk_status where id = (t ->> 'id')::uuid;
    for tr in select * from jsonb_array_elements(t -> 'translations') loop
      insert into public.tbt_talk_translations (version_id, language, content, source, status)
      values ((t ->> 'version_id')::uuid, (tr ->> 'language')::public.tbt_language, tr -> 'content', 'claude', 'draft');
    end loop;
  end loop;
  update public.tbt_talks k set paired_talk_id = (t ->> 'paired_talk_id')::uuid
    from jsonb_array_elements(_payload -> 'talks') t where k.id = (t ->> 'id')::uuid and t ->> 'paired_talk_id' is not null;
  update public.tbt_ideas d set talk_id = (i ->> 'talk_id')::uuid
    from jsonb_array_elements(_payload -> 'ideas') i where d.id = (i ->> 'id')::uuid and i ->> 'talk_id' is not null;

  for s in select * from jsonb_array_elements(_payload -> 'plan_slots') loop
    insert into public.tbt_plan_slots (id, month, season, theme, key_dates, item_type, talk_id, idea_id, kind, note, audience)
    values ((s ->> 'id')::uuid, (s ->> 'month')::date, (s ->> 'season')::public.tbt_season, s ->> 'theme', s ->> 'key_dates', (s ->> 'item_type')::public.tbt_plan_item_type,
            (s ->> 'talk_id')::uuid, (s ->> 'idea_id')::uuid, (s ->> 'kind')::public.tbt_plan_kind, s ->> 'note', s ->> 'audience');
  end loop;

  for l in select * from jsonb_array_elements(_payload -> 'law_items') loop
    insert into public.tbt_law_items (id, title, effective, affects, meaning, status_note, verification, source_url, linked_idea_codes)
    values ((l ->> 'id')::uuid, l ->> 'title', l ->> 'effective', l ->> 'affects', l ->> 'meaning', l ->> 'status_note', (l ->> 'verification')::public.tbt_verification,
            l ->> 'source_url', array(select jsonb_array_elements_text(l -> 'linked_idea_codes')));
  end loop;

  update public.tbt_standard set sections = _payload -> 'standard' -> 'sections', rules = _payload -> 'standard' -> 'rules' where version = 1;

  -- Today's sign-offs become one earlier session per talk. The original records are only read.
  for t in select * from jsonb_array_elements(_payload -> 'talks') loop
    continue when t ->> 'legacy_id' is null or t ->> 'approved_at' is null;
    continue when not exists (select 1 from public.toolbox_talk_signatures where toolbox_talk_id = (t ->> 'legacy_id')::uuid)
              and not exists (select 1 from public.toolbox_talk_guest_signatures where toolbox_talk_id = (t ->> 'legacy_id')::uuid);
    insert into public.tbt_sessions (talk_id, version_id, date_time, group_label, audience_groups, status, source, closed_at, questions_raised)
    select (t ->> 'id')::uuid, (t ->> 'version_id')::uuid, min(x.signed_at), 'Sign-offs from the earlier Toolbox Talks page',
           array(select jsonb_array_elements_text(t -> 'audience_groups')), 'closed', 'legacy_paper', max(x.signed_at), null
      from (select signed_at from public.toolbox_talk_signatures where toolbox_talk_id = (t ->> 'legacy_id')::uuid
            union all select signed_at from public.toolbox_talk_guest_signatures where toolbox_talk_id = (t ->> 'legacy_id')::uuid) x
    returning id into sess;
    insert into public.tbt_signatures (session_id, talk_id, version_id, user_id, language, signature_svg, signed_at, method)
    select distinct on (g.user_id) sess, (t ->> 'id')::uuid, (t ->> 'version_id')::uuid, g.user_id, 'en',
           case when g.signature_image like 'data:image/%' then '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 150"><image href="' || g.signature_image || '" width="400" height="150"/></svg>' end,
           g.signed_at, 'paper_entry'
      from public.toolbox_talk_signatures g join public.profiles p on p.id = g.user_id
     where g.toolbox_talk_id = (t ->> 'legacy_id')::uuid and not public.tbt_is_shared_account(g.user_id)
     order by g.user_id, g.signed_at;
    insert into public.tbt_signatures (session_id, talk_id, version_id, guest_name, guest_company, language, signature_svg, signed_at, method)
    select sess, (t ->> 'id')::uuid, (t ->> 'version_id')::uuid, g.signer_name, g.company_name, 'en',
           case when g.signature_image like 'data:image/%' then '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 150"><image href="' || g.signature_image || '" width="400" height="150"/></svg>' end,
           g.signed_at, 'paper_entry'
      from public.toolbox_talk_guest_signatures g where g.toolbox_talk_id = (t ->> 'legacy_id')::uuid and nullif(btrim(g.signer_name), '') is not null;
  end loop;

  perform setval('public.tbt_talk_number_seq', (select max(number) from public.tbt_talks));
  select jsonb_build_object(
    'talks', (select count(*) from public.tbt_talks), 'ideas', (select count(*) from public.tbt_ideas),
    'plan_months', (select count(distinct month) from public.tbt_plan_slots), 'law_items', (select count(*) from public.tbt_law_items),
    'translations', (select count(*) from public.tbt_talk_translations), 'sessions', (select count(*) from public.tbt_sessions),
    'signatures', (select count(*) from public.tbt_signatures)) into result;
  return result;
end $$;
revoke execute on function public.tbt_import_programme(jsonb, uuid) from public, anon, authenticated;
grant execute on function public.tbt_import_programme(jsonb, uuid) to service_role;