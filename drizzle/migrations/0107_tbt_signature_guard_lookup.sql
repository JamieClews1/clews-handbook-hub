
create or replace function public.tbt_signature_context(_session_id uuid, _version_id uuid, _language public.tbt_language)
returns table (talk_id uuid, version_id uuid, status public.tbt_session_status, translation_approved boolean)
language sql stable security definer set search_path = public as $$
  select s.talk_id, s.version_id, s.status,
         exists (select 1 from public.tbt_talk_translations tr
                  where tr.version_id = _version_id and tr.language = _language and tr.status = 'approved')
    from public.tbt_sessions s where s.id = _session_id
$$;
revoke execute on function public.tbt_signature_context(uuid, uuid, public.tbt_language) from public, anon;
grant execute on function public.tbt_signature_context(uuid, uuid, public.tbt_language) to authenticated, service_role;

create or replace function public.tbt_guard_signature() returns trigger language plpgsql set search_path = public as $$
declare uid uuid := auth.uid(); api boolean := current_user in ('authenticated','anon','service_role'); ctx record;
begin
  if tg_op in ('UPDATE','DELETE') then
    if api then raise exception 'Signatures cannot be changed. Record a new signature that replaces it'; end if;
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  select * into ctx from public.tbt_signature_context(new.session_id, new.version_id, new.language);
  if not found or ctx.talk_id <> new.talk_id or ctx.version_id <> new.version_id then
    raise exception 'The signature does not match its session';
  end if;
  if new.user_id is not null and public.tbt_is_shared_account(new.user_id) then
    raise exception 'Shared accounts cannot sign. Each person signs under their own name';
  end if;
  if api then
    if ctx.status = 'closed' then raise exception 'This session is closed'; end if;
    if new.language <> 'en' and not ctx.translation_approved then
      raise exception 'This translation has not been approved for signing yet';
    end if;
    if uid is not null and not public.tbt_can_deliver(uid) then
      new.signed_at := now();
    end if;
  end if;
  return new;
end $$;
