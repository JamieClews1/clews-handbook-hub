create or replace function public.tbt_sign_context(_talk_id uuid default null, _session_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  s public.tbt_sessions%rowtype;
  t public.tbt_talks%rowtype;
  v public.tbt_talk_versions%rowtype;
begin
  if uid is null or not public.is_staff(uid) then raise exception 'Please sign in to read this talk'; end if;
  if _session_id is not null then
    select * into s from public.tbt_sessions where id = _session_id;
    if not found then raise exception 'This sign-off link is no longer available'; end if;
    select * into t from public.tbt_talks where id = s.talk_id;
    select * into v from public.tbt_talk_versions where id = s.version_id;
    if not (public.tbt_is_member(uid)
            or (case when cardinality(s.audience_groups) > 0 then s.audience_groups else t.audience_groups end) && public.tbt_user_groups(uid)) then
      raise exception 'This talk is not for your team';
    end if;
  else
    select * into t from public.tbt_talks where id = _talk_id;
    if not found or not public.tbt_talk_visible(t.id, uid) then raise exception 'This talk is not available to you'; end if;
    select * into v from public.tbt_talk_versions where id = t.current_version_id;
  end if;
  if v.id is null or v.approved_at is null then raise exception 'This talk is not ready to sign yet'; end if;
  return jsonb_build_object(
    'talk', jsonb_build_object('id', t.id, 'number', t.number, 'title', t.title, 'duration_minutes', t.duration_minutes,
                               'audience_groups', t.audience_groups, 'mandatory', t.mandatory),
    'version', jsonb_build_object('id', v.id, 'version_no', v.version_no, 'why', v.why, 'key_hazards', v.key_hazards,
                                  'expectations', v.expectations, 'key_messages', v.key_messages,
                                  'discussion_questions', v.discussion_questions),
    'translations', coalesce((select jsonb_agg(jsonb_build_object('language', tr.language, 'content', tr.content))
                                from public.tbt_talk_translations tr
                               where tr.version_id = v.id and tr.status = 'approved' and tr.language <> 'en'), '[]'::jsonb),
    'session', case when _session_id is null then null
                    else jsonb_build_object('id', s.id, 'status', s.status, 'date_time', s.date_time, 'group_label', s.group_label) end,
    'signed_at', (select max(g.signed_at) from public.tbt_signatures g where g.talk_id = t.id and g.version_id = v.id and g.user_id = uid),
    'shared_account', public.tbt_is_shared_account(uid)
  );
end $$;

create or replace function public.tbt_sign_talk(_talk_id uuid, _session_id uuid, _language public.tbt_language, _signature_svg text, _read_seconds integer)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  s public.tbt_sessions%rowtype;
  t public.tbt_talks%rowtype;
  vid uuid;
  sid uuid;
  existing uuid;
  new_id uuid;
begin
  if uid is null or not public.is_staff(uid) then raise exception 'Please sign in to sign this talk'; end if;
  if public.tbt_is_shared_account(uid) then raise exception 'Shared accounts cannot sign. Each person signs under their own name'; end if;
  if _signature_svg is null or length(_signature_svg) < 40 or length(_signature_svg) > 400000 then
    raise exception 'Please sign in the box before confirming';
  end if;
  if _session_id is not null then
    select * into s from public.tbt_sessions where id = _session_id;
    if not found then raise exception 'This sign-off link is no longer available'; end if;
    if s.status <> 'open' then raise exception 'This session is closed'; end if;
    select * into t from public.tbt_talks where id = s.talk_id;
    if not ((case when cardinality(s.audience_groups) > 0 then s.audience_groups else t.audience_groups end) && public.tbt_user_groups(uid)) then
      raise exception 'This talk is not for your team';
    end if;
    vid := s.version_id;
    sid := s.id;
  else
    select * into t from public.tbt_talks where id = _talk_id;
    if not found or not public.tbt_talk_visible(t.id, uid) then raise exception 'This talk is not available to you'; end if;
    vid := t.current_version_id;
  end if;
  if _language <> 'en' and not exists (
    select 1 from public.tbt_talk_translations tr where tr.version_id = vid and tr.language = _language and tr.status = 'approved'
  ) then
    raise exception 'This translation has not been approved for signing yet';
  end if;
  select g.id into existing from public.tbt_signatures g where g.talk_id = t.id and g.version_id = vid and g.user_id = uid limit 1;
  if existing is not null then return existing; end if;
  if sid is null then
    select x.id into sid from public.tbt_sessions x
     where x.talk_id = t.id and x.version_id = vid and x.source = 'remote' and x.status = 'open'
     order by x.created_at limit 1;
    if sid is null then
      insert into public.tbt_sessions (talk_id, version_id, source, group_label, audience_groups)
      values (t.id, vid, 'remote', 'Read and sign', t.audience_groups) returning id into sid;
    end if;
  end if;
  insert into public.tbt_signatures (session_id, talk_id, version_id, user_id, language, signature_svg, method, read_seconds)
  values (sid, t.id, vid, uid, _language, _signature_svg, 'remote_link', greatest(0, coalesce(_read_seconds, 0)))
  returning id into new_id;
  return new_id;
end $$;

create or replace function public.tbt_activate_standard(_standard_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tbt_is_admin(auth.uid()) then raise exception 'Only the Toolbox Talks admin can change the active writing standard'; end if;
  if not exists (select 1 from public.tbt_standard where id = _standard_id) then raise exception 'That version was not found'; end if;
  update public.tbt_standard set active = false where active and id <> _standard_id;
  update public.tbt_standard set active = true where id = _standard_id;
end $$;

revoke execute on function public.tbt_sign_context(uuid, uuid), public.tbt_sign_talk(uuid, uuid, public.tbt_language, text, integer), public.tbt_activate_standard(uuid) from public, anon;
grant execute on function public.tbt_sign_context(uuid, uuid), public.tbt_sign_talk(uuid, uuid, public.tbt_language, text, integer), public.tbt_activate_standard(uuid) to authenticated, service_role;