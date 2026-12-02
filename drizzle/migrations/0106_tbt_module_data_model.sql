
-- ===== Enums =====
create type public.tbt_role as enum ('tbt_admin','tbt_author','tbt_approver','tbt_translation_reviewer','tbt_deliverer');
create type public.tbt_audience_format as enum ('shared','separate','drivers_only','yard_only','all_staff');
create type public.tbt_talk_status as enum ('drafting','in_review','approved','banked','scheduled','published','retired');
create type public.tbt_author_type as enum ('human','claude','mixed');
create type public.tbt_language as enum ('en','pl','uk','ro');
create type public.tbt_translation_source as enum ('human','claude');
create type public.tbt_translation_status as enum ('draft','reviewed','approved');
create type public.tbt_idea_audience as enum ('drivers','yard','all_staff');
create type public.tbt_priority as enum ('high','medium','low');
create type public.tbt_idea_status as enum ('idea','planned','drafting','in_review','approved');
create type public.tbt_season as enum ('winter','spring','summer','autumn');
create type public.tbt_plan_item_type as enum ('talk','idea');
create type public.tbt_plan_kind as enum ('re_run','new','swap');
create type public.tbt_verification as enum ('confirmed','check','planned');
create type public.tbt_session_status as enum ('open','closed');
create type public.tbt_session_source as enum ('live','remote','legacy_paper');
create type public.tbt_signature_method as enum ('tablet','remote_link','paper_entry');

create sequence public.tbt_talk_number_seq start with 38;
grant usage on sequence public.tbt_talk_number_seq to authenticated, service_role;

-- ===== Tables =====
create table public.tbt_role_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.tbt_role not null,
  languages public.tbt_language[] not null default '{}',
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  unique (user_id, role)
);
grant select, insert, update, delete on public.tbt_role_grants to authenticated;
grant all on public.tbt_role_grants to service_role;
alter table public.tbt_role_grants enable row level security;

create table public.tbt_settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  value jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
grant select, insert, update, delete on public.tbt_settings to authenticated;
grant all on public.tbt_settings to service_role;
alter table public.tbt_settings enable row level security;

create table public.tbt_ideas (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  audience public.tbt_idea_audience not null,
  topic text not null,
  area text,
  covers text,
  why_now text,
  pairs_with_code text,
  priority public.tbt_priority not null default 'medium',
  format public.tbt_audience_format,
  format_reason text,
  planned_month date check (planned_month is null or extract(day from planned_month) = 1),
  status public.tbt_idea_status not null default 'idea',
  talk_id uuid,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
grant select, insert, update, delete on public.tbt_ideas to authenticated;
grant all on public.tbt_ideas to service_role;
alter table public.tbt_ideas enable row level security;

create table public.tbt_talks (
  id uuid primary key default gen_random_uuid(),
  number integer not null unique default nextval('public.tbt_talk_number_seq'),
  title text not null check (btrim(title) <> '' and title !~* 'TBT[\s\-]*\d'),
  audience_format public.tbt_audience_format not null default 'shared',
  audience_groups text[] not null default '{}' check (audience_groups <@ array['driver','yard','office','management']::text[]),
  paired_talk_id uuid references public.tbt_talks(id) on delete set null,
  mandatory boolean not null default false,
  status public.tbt_talk_status not null default 'drafting',
  owner_id uuid references public.profiles(id) on delete set null,
  approver_id uuid references public.profiles(id) on delete set null,
  current_version_id uuid,
  source_idea_id uuid references public.tbt_ideas(id) on delete set null,
  area text,
  season_tags text[] not null default '{}' check (season_tags <@ array['winter','spring','summer','autumn','all_year']::text[]),
  duration_minutes integer not null default 15 check (duration_minutes between 1 and 120),
  review_due date,
  last_run_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
alter sequence public.tbt_talk_number_seq owned by public.tbt_talks.number;
grant select, insert, update, delete on public.tbt_talks to authenticated;
grant all on public.tbt_talks to service_role;
alter table public.tbt_talks enable row level security;
alter table public.tbt_ideas add constraint tbt_ideas_talk_id_fkey foreign key (talk_id) references public.tbt_talks(id) on delete set null;
create index tbt_talks_status_idx on public.tbt_talks(status);

create table public.tbt_talk_versions (
  id uuid primary key default gen_random_uuid(),
  talk_id uuid not null references public.tbt_talks(id) on delete cascade,
  version_no integer not null check (version_no > 0),
  why text not null default '',
  key_hazards text[] not null default '{}',
  expectations jsonb not null default '{"shared":[],"drivers":[],"yard":[],"emergency_steps":[]}'::jsonb,
  key_messages text[] not null default '{}',
  discussion_questions text[] not null default '{}',
  sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array'),
  standard_check jsonb,
  author_type public.tbt_author_type not null default 'human',
  ai_run_id uuid,
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  unverified_accepted_note text,
  change_note text,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  unique (talk_id, version_no)
);
grant select, insert, update, delete on public.tbt_talk_versions to authenticated;
grant all on public.tbt_talk_versions to service_role;
alter table public.tbt_talk_versions enable row level security;
alter table public.tbt_talks add constraint tbt_talks_current_version_id_fkey foreign key (current_version_id) references public.tbt_talk_versions(id) on delete set null;

create table public.tbt_talk_translations (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.tbt_talk_versions(id) on delete cascade,
  language public.tbt_language not null,
  content jsonb not null default '{}'::jsonb,
  back_translation text,
  source public.tbt_translation_source not null default 'human',
  status public.tbt_translation_status not null default 'draft',
  reviewer_id uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  unique (version_id, language)
);
grant select, insert, update, delete on public.tbt_talk_translations to authenticated;
grant all on public.tbt_talk_translations to service_role;
alter table public.tbt_talk_translations enable row level security;

create table public.tbt_plan_slots (
  id uuid primary key default gen_random_uuid(),
  month date not null check (extract(day from month) = 1),
  week integer check (week is null or week between 1 and 53),
  season public.tbt_season,
  theme text,
  key_dates text,
  item_type public.tbt_plan_item_type not null,
  talk_id uuid references public.tbt_talks(id) on delete cascade,
  idea_id uuid references public.tbt_ideas(id) on delete cascade,
  kind public.tbt_plan_kind not null default 'new',
  note text,
  audience text,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  check ((item_type = 'talk' and talk_id is not null) or (item_type = 'idea' and idea_id is not null))
);
grant select, insert, update, delete on public.tbt_plan_slots to authenticated;
grant all on public.tbt_plan_slots to service_role;
alter table public.tbt_plan_slots enable row level security;
create index tbt_plan_slots_month_idx on public.tbt_plan_slots(month);
create index tbt_plan_slots_talk_idx on public.tbt_plan_slots(talk_id);
create index tbt_plan_slots_idea_idx on public.tbt_plan_slots(idea_id);

create table public.tbt_law_items (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  effective text,
  affects text,
  meaning text,
  status_note text,
  verification public.tbt_verification not null default 'check',
  source_url text,
  linked_idea_codes text[] not null default '{}',
  last_checked date,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
grant select, insert, update, delete on public.tbt_law_items to authenticated;
grant all on public.tbt_law_items to service_role;
alter table public.tbt_law_items enable row level security;

create table public.tbt_standard (
  id uuid primary key default gen_random_uuid(),
  version integer not null unique,
  sections jsonb not null default '[]'::jsonb,
  rules jsonb not null default '[]'::jsonb,
  active boolean not null default false,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
create unique index tbt_standard_one_active on public.tbt_standard(active) where active;
grant select, insert, update, delete on public.tbt_standard to authenticated;
grant all on public.tbt_standard to service_role;
alter table public.tbt_standard enable row level security;

create table public.tbt_sessions (
  id uuid primary key default gen_random_uuid(),
  talk_id uuid not null references public.tbt_talks(id) on delete restrict,
  version_id uuid not null references public.tbt_talk_versions(id) on delete restrict,
  date_time timestamptz not null default now(),
  site text,
  group_label text,
  audience_groups text[] not null default '{}' check (audience_groups <@ array['driver','yard','office','management']::text[]),
  delivered_by uuid references public.profiles(id) on delete set null,
  languages_used text[] not null default '{en}' check (languages_used <@ array['en','pl','uk','ro']::text[]),
  questions_raised text,
  actions jsonb not null default '[]'::jsonb check (jsonb_typeof(actions) = 'array'),
  status public.tbt_session_status not null default 'open',
  source public.tbt_session_source not null default 'live',
  closed_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
grant select, insert, update, delete on public.tbt_sessions to authenticated;
grant all on public.tbt_sessions to service_role;
alter table public.tbt_sessions enable row level security;
create index tbt_sessions_talk_idx on public.tbt_sessions(talk_id);
create index tbt_sessions_date_idx on public.tbt_sessions(date_time desc);

create table public.tbt_signatures (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.tbt_sessions(id) on delete restrict,
  talk_id uuid not null references public.tbt_talks(id) on delete restrict,
  version_id uuid not null references public.tbt_talk_versions(id) on delete restrict,
  user_id uuid references public.profiles(id) on delete restrict,
  guest_name text,
  guest_company text,
  language public.tbt_language not null default 'en',
  signature_svg text,
  signed_at timestamptz not null default now(),
  method public.tbt_signature_method not null default 'tablet',
  read_seconds integer check (read_seconds is null or read_seconds >= 0),
  replaces_signature_id uuid references public.tbt_signatures(id) on delete restrict,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  check (user_id is not null or nullif(btrim(guest_name), '') is not null)
);
create unique index tbt_signatures_one_per_person on public.tbt_signatures(talk_id, version_id, user_id)
  where user_id is not null and replaces_signature_id is null;
create index tbt_signatures_session_idx on public.tbt_signatures(session_id);
create index tbt_signatures_user_idx on public.tbt_signatures(user_id);
grant select, insert on public.tbt_signatures to authenticated;
grant all on public.tbt_signatures to service_role;
alter table public.tbt_signatures enable row level security;

create table public.tbt_ai_runs (
  id uuid primary key default gen_random_uuid(),
  talk_id uuid references public.tbt_talks(id) on delete set null,
  idea_id uuid references public.tbt_ideas(id) on delete set null,
  action text not null,
  model text,
  prompt_version text,
  input_hash text,
  output jsonb,
  tokens_in integer,
  tokens_out integer,
  latency_ms integer,
  status text not null default 'ok',
  error text,
  requested_by uuid,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
grant select on public.tbt_ai_runs to authenticated;
grant all on public.tbt_ai_runs to service_role;
alter table public.tbt_ai_runs enable row level security;
create index tbt_ai_runs_talk_idx on public.tbt_ai_runs(talk_id);
alter table public.tbt_talk_versions add constraint tbt_talk_versions_ai_run_id_fkey foreign key (ai_run_id) references public.tbt_ai_runs(id) on delete set null;

create table public.tbt_talk_history (
  id uuid primary key default gen_random_uuid(),
  talk_id uuid not null references public.tbt_talks(id) on delete cascade,
  version_id uuid,
  event text not null,
  from_status text,
  to_status text,
  note text,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
grant select on public.tbt_talk_history to authenticated;
grant all on public.tbt_talk_history to service_role;
alter table public.tbt_talk_history enable row level security;
create index tbt_talk_history_talk_idx on public.tbt_talk_history(talk_id, created_at desc);

-- ===== Permission helpers =====
create or replace function public.tbt_has_role(_user_id uuid, _role public.tbt_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tbt_role_grants g
    join public.profiles p on p.id = g.user_id
    where g.user_id = _user_id and g.role = _role and p.is_archived is not true
  )
$$;
create or replace function public.tbt_is_admin(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tbt_has_role(_user_id, 'tbt_admin')
$$;
create or replace function public.tbt_can_author(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tbt_has_role(_user_id, 'tbt_admin') or public.tbt_has_role(_user_id, 'tbt_author') or public.tbt_has_role(_user_id, 'tbt_approver')
$$;
create or replace function public.tbt_can_approve(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tbt_has_role(_user_id, 'tbt_admin') or public.tbt_has_role(_user_id, 'tbt_approver')
$$;
create or replace function public.tbt_can_deliver(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tbt_has_role(_user_id, 'tbt_admin') or public.tbt_has_role(_user_id, 'tbt_deliverer')
$$;
create or replace function public.tbt_can_review_language(_user_id uuid, _language public.tbt_language)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tbt_has_role(_user_id, 'tbt_admin') or exists (
    select 1 from public.tbt_role_grants g join public.profiles p on p.id = g.user_id
    where g.user_id = _user_id and g.role = 'tbt_translation_reviewer' and _language = any(g.languages) and p.is_archived is not true
  )
$$;
create or replace function public.tbt_is_member(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tbt_role_grants g join public.profiles p on p.id = g.user_id
    where g.user_id = _user_id and p.is_archived is not true
  )
$$;
create or replace function public.tbt_user_groups(_user_id uuid)
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce((select p.user_types::text[] from public.profiles p where p.id = _user_id and p.is_archived is not true), '{}'::text[])
$$;
create or replace function public.tbt_is_shared_account(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tbt_settings s
    where s.key = 'shared_accounts' and jsonb_typeof(s.value) = 'array' and s.value ? _user_id::text
  )
$$;
create or replace function public.tbt_talk_visible(_talk_id uuid, _user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tbt_talks t
    where t.id = _talk_id and t.status = 'published'
      and public.is_staff(_user_id)
      and t.audience_groups && public.tbt_user_groups(_user_id)
  )
$$;
create or replace function public.tbt_version_visible(_version_id uuid, _user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tbt_talks t
    where t.current_version_id = _version_id and public.tbt_talk_visible(t.id, _user_id)
  )
$$;
revoke execute on function public.tbt_has_role(uuid, public.tbt_role), public.tbt_is_admin(uuid), public.tbt_can_author(uuid), public.tbt_can_approve(uuid), public.tbt_can_deliver(uuid), public.tbt_can_review_language(uuid, public.tbt_language), public.tbt_is_member(uuid), public.tbt_user_groups(uuid), public.tbt_is_shared_account(uuid), public.tbt_talk_visible(uuid, uuid), public.tbt_version_visible(uuid, uuid) from public, anon;
grant execute on function public.tbt_has_role(uuid, public.tbt_role), public.tbt_is_admin(uuid), public.tbt_can_author(uuid), public.tbt_can_approve(uuid), public.tbt_can_deliver(uuid), public.tbt_can_review_language(uuid, public.tbt_language), public.tbt_is_member(uuid), public.tbt_user_groups(uuid), public.tbt_is_shared_account(uuid), public.tbt_talk_visible(uuid, uuid), public.tbt_version_visible(uuid, uuid) to authenticated, service_role;

-- ===== Audit stamps =====
create or replace function public.tbt_stamp() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := coalesce(new.created_at, now());
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.updated_at := coalesce(new.updated_at, now());
    new.updated_by := coalesce(auth.uid(), new.updated_by);
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    new.updated_at := now();
    new.updated_by := coalesce(auth.uid(), new.updated_by);
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['tbt_role_grants','tbt_settings','tbt_ideas','tbt_talks','tbt_talk_versions','tbt_talk_translations','tbt_plan_slots','tbt_law_items','tbt_standard','tbt_sessions','tbt_signatures','tbt_ai_runs','tbt_talk_history'] loop
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.tbt_stamp()', t || '_stamp', t);
  end loop;
end $$;

-- ===== Guards =====
-- Calls from the app (signed-in people) and from server functions are checked; database maintenance is not.
create or replace function public.tbt_guard_talk() returns trigger language plpgsql set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if current_user not in ('authenticated','anon','service_role') then return new; end if;
  if tg_op = 'INSERT' then
    new.number := nextval('public.tbt_talk_number_seq');
    if new.status <> 'drafting' then raise exception 'A new talk starts as a draft'; end if;
    return new;
  end if;
  if new.number is distinct from old.number then raise exception 'A talk number cannot be changed'; end if;
  if uid is null then
    if old.status <> 'drafting' or new.status <> 'drafting' then
      raise exception 'Automated changes are limited to drafts';
    end if;
    return new;
  end if;
  if new.status is distinct from old.status then
    if new.status in ('approved','banked','scheduled','published') and not public.tbt_can_approve(uid) then
      raise exception 'Only an approver can approve, bank, schedule or publish a talk';
    end if;
    if new.status = 'retired' and not public.tbt_is_admin(uid) then
      raise exception 'Only the Toolbox Talks admin can retire a talk';
    end if;
  end if;
  if new.status in ('approved','banked','scheduled','published')
     and (new.status is distinct from old.status or new.current_version_id is distinct from old.current_version_id)
     and not exists (select 1 from public.tbt_talk_versions v where v.id = new.current_version_id and v.talk_id = new.id and v.approved_at is not null) then
    raise exception 'Approve the current version before this talk can move on';
  end if;
  return new;
end $$;
create trigger tbt_talks_guard before insert or update on public.tbt_talks for each row execute function public.tbt_guard_talk();

create or replace function public.tbt_guard_version() returns trigger language plpgsql set search_path = public as $$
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
  if old.approved_at is not null then
    raise exception 'Approved versions are read-only. Create a new version to make changes';
  end if;
  if new.talk_id is distinct from old.talk_id or new.version_no is distinct from old.version_no then
    raise exception 'A version cannot be moved or renumbered';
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
end $$;
create trigger tbt_talk_versions_guard before insert or update or delete on public.tbt_talk_versions for each row execute function public.tbt_guard_version();

create or replace function public.tbt_guard_translation() returns trigger language plpgsql set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if current_user not in ('authenticated','anon','service_role') then return new; end if;
  if tg_op = 'UPDATE' then
    if new.version_id is distinct from old.version_id or new.language is distinct from old.language then
      raise exception 'A translation cannot be moved to another version or language';
    end if;
    if old.status <> 'draft' and new.content is distinct from old.content then
      new.status := 'draft';
      new.reviewer_id := null;
      new.reviewed_at := null;
    end if;
  end if;
  if new.status <> 'draft' and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    if uid is null or not public.tbt_can_review_language(uid, new.language) then
      raise exception 'Only a reviewer for this language can mark a translation reviewed or approved';
    end if;
    new.reviewer_id := uid;
    new.reviewed_at := now();
  elsif new.status = 'draft' then
    new.reviewer_id := null;
    new.reviewed_at := null;
  end if;
  return new;
end $$;
create trigger tbt_talk_translations_guard before insert or update on public.tbt_talk_translations for each row execute function public.tbt_guard_translation();

create or replace function public.tbt_guard_session() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if current_user in ('authenticated','anon','service_role') and old.status = 'closed' then
      raise exception 'A closed session cannot be deleted';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and current_user in ('authenticated','anon','service_role') then
    if old.status = 'closed' then raise exception 'A closed session cannot be changed'; end if;
    if new.talk_id is distinct from old.talk_id or new.version_id is distinct from old.version_id then
      raise exception 'A session cannot be moved to another talk';
    end if;
  end if;
  if tg_op = 'INSERT' or new.version_id is distinct from old.version_id then
    if not exists (select 1 from public.tbt_talk_versions v where v.id = new.version_id and v.talk_id = new.talk_id and v.approved_at is not null) then
      raise exception 'A session can only be run from an approved version of the talk';
    end if;
  end if;
  if new.status = 'closed' and (tg_op = 'INSERT' or old.status <> 'closed') then
    new.closed_at := coalesce(new.closed_at, now());
  end if;
  return new;
end $$;
create trigger tbt_sessions_guard before insert or update or delete on public.tbt_sessions for each row execute function public.tbt_guard_session();

create or replace function public.tbt_session_touch_talk() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.tbt_talks set last_run_at = new.date_time
   where id = new.talk_id and (last_run_at is null or last_run_at < new.date_time);
  return new;
end $$;
create trigger tbt_sessions_touch_talk after insert on public.tbt_sessions for each row execute function public.tbt_session_touch_talk();

create or replace function public.tbt_guard_signature() returns trigger language plpgsql set search_path = public as $$
declare uid uuid := auth.uid(); api boolean := current_user in ('authenticated','anon','service_role'); sess public.tbt_sessions%rowtype;
begin
  if tg_op in ('UPDATE','DELETE') then
    if api then raise exception 'Signatures cannot be changed. Record a new signature that replaces it'; end if;
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  select * into sess from public.tbt_sessions where id = new.session_id;
  if not found or sess.talk_id <> new.talk_id or sess.version_id <> new.version_id then
    raise exception 'The signature does not match its session';
  end if;
  if new.user_id is not null and public.tbt_is_shared_account(new.user_id) then
    raise exception 'Shared accounts cannot sign. Each person signs under their own name';
  end if;
  if api then
    if sess.status = 'closed' then raise exception 'This session is closed'; end if;
    if new.language <> 'en' and not exists (
      select 1 from public.tbt_talk_translations tr where tr.version_id = new.version_id and tr.language = new.language and tr.status = 'approved'
    ) then
      raise exception 'This translation has not been approved for signing yet';
    end if;
    if uid is not null and not public.tbt_can_deliver(uid) then
      new.signed_at := now();
    end if;
  end if;
  return new;
end $$;
create trigger tbt_signatures_guard before insert or update or delete on public.tbt_signatures for each row execute function public.tbt_guard_signature();

-- ===== History =====
create or replace function public.tbt_log_history() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'tbt_talks' then
    if tg_op = 'INSERT' then
      insert into public.tbt_talk_history (talk_id, version_id, event, to_status) values (new.id, new.current_version_id, 'created', new.status::text);
    elsif new.status is distinct from old.status then
      insert into public.tbt_talk_history (talk_id, version_id, event, from_status, to_status) values (new.id, new.current_version_id, 'status_changed', old.status::text, new.status::text);
    end if;
  elsif tg_table_name = 'tbt_talk_versions' then
    if tg_op = 'INSERT' then
      insert into public.tbt_talk_history (talk_id, version_id, event, note) values (new.talk_id, new.id, 'version_created', 'v' || new.version_no || coalesce(' — ' || nullif(btrim(new.change_note), ''), ''));
    elsif old.approved_at is null and new.approved_at is not null then
      insert into public.tbt_talk_history (talk_id, version_id, event, note) values (new.talk_id, new.id, 'version_approved', 'v' || new.version_no || coalesce(' — unverified facts accepted: ' || nullif(btrim(new.unverified_accepted_note), ''), ''));
    end if;
  elsif tg_table_name = 'tbt_talk_translations' then
    if tg_op = 'INSERT' or new.status is distinct from old.status then
      insert into public.tbt_talk_history (talk_id, version_id, event, from_status, to_status, note)
      select v.talk_id, v.id, 'translation_status', case when tg_op = 'UPDATE' then old.status::text end, new.status::text, new.language::text
      from public.tbt_talk_versions v where v.id = new.version_id;
    end if;
  end if;
  return new;
end $$;
create trigger tbt_talks_history after insert or update on public.tbt_talks for each row execute function public.tbt_log_history();
create trigger tbt_talk_versions_history after insert or update on public.tbt_talk_versions for each row execute function public.tbt_log_history();
create trigger tbt_talk_translations_history after insert or update on public.tbt_talk_translations for each row execute function public.tbt_log_history();

-- ===== Row-level security =====
create policy "Own grants or TBT admin can read grants" on public.tbt_role_grants for select to authenticated
  using (user_id = (select auth.uid()) or (select public.tbt_is_admin((select auth.uid()))));
create policy "TBT admin manages grants" on public.tbt_role_grants for all to authenticated
  using ((select public.tbt_is_admin((select auth.uid())))) with check ((select public.tbt_is_admin((select auth.uid()))));

create policy "Members read settings" on public.tbt_settings for select to authenticated
  using ((select public.tbt_is_member((select auth.uid()))));
create policy "TBT admin manages settings" on public.tbt_settings for all to authenticated
  using ((select public.tbt_is_admin((select auth.uid())))) with check ((select public.tbt_is_admin((select auth.uid()))));

create policy "Members read all talks, staff read talks published to their groups" on public.tbt_talks for select to authenticated
  using ((select public.tbt_is_member((select auth.uid())))
    or (status = 'published' and (select public.is_staff((select auth.uid()))) and audience_groups && (select public.tbt_user_groups((select auth.uid())))));
create policy "Authors create talks" on public.tbt_talks for insert to authenticated
  with check ((select public.tbt_can_author((select auth.uid()))));
create policy "Authors edit talks" on public.tbt_talks for update to authenticated
  using ((select public.tbt_can_author((select auth.uid())))) with check ((select public.tbt_can_author((select auth.uid()))));
create policy "TBT admin deletes talks" on public.tbt_talks for delete to authenticated
  using ((select public.tbt_is_admin((select auth.uid()))));

create policy "Members read all versions, staff read the live version of their talks" on public.tbt_talk_versions for select to authenticated
  using ((select public.tbt_is_member((select auth.uid()))) or public.tbt_version_visible(id, (select auth.uid())));
create policy "Authors create versions" on public.tbt_talk_versions for insert to authenticated
  with check ((select public.tbt_can_author((select auth.uid()))));
create policy "Authors edit versions" on public.tbt_talk_versions for update to authenticated
  using ((select public.tbt_can_author((select auth.uid())))) with check ((select public.tbt_can_author((select auth.uid()))));
create policy "Authors delete draft versions" on public.tbt_talk_versions for delete to authenticated
  using ((select public.tbt_can_author((select auth.uid()))));

create policy "Members read all translations, staff read approved ones for their talks" on public.tbt_talk_translations for select to authenticated
  using ((select public.tbt_is_member((select auth.uid())))
    or (status = 'approved' and public.tbt_version_visible(version_id, (select auth.uid()))));
create policy "Authors and reviewers create translations" on public.tbt_talk_translations for insert to authenticated
  with check ((select public.tbt_can_author((select auth.uid()))) or public.tbt_can_review_language((select auth.uid()), language));
create policy "Authors and reviewers edit translations" on public.tbt_talk_translations for update to authenticated
  using ((select public.tbt_can_author((select auth.uid()))) or public.tbt_can_review_language((select auth.uid()), language))
  with check ((select public.tbt_can_author((select auth.uid()))) or public.tbt_can_review_language((select auth.uid()), language));
create policy "Authors delete translations" on public.tbt_talk_translations for delete to authenticated
  using ((select public.tbt_can_author((select auth.uid()))) and status <> 'approved');

create policy "Members read ideas" on public.tbt_ideas for select to authenticated using ((select public.tbt_is_member((select auth.uid()))));
create policy "Authors manage ideas" on public.tbt_ideas for all to authenticated
  using ((select public.tbt_can_author((select auth.uid())))) with check ((select public.tbt_can_author((select auth.uid()))));

create policy "Members read plan" on public.tbt_plan_slots for select to authenticated using ((select public.tbt_is_member((select auth.uid()))));
create policy "Authors manage plan" on public.tbt_plan_slots for all to authenticated
  using ((select public.tbt_can_author((select auth.uid())))) with check ((select public.tbt_can_author((select auth.uid()))));

create policy "Members read law watch" on public.tbt_law_items for select to authenticated using ((select public.tbt_is_member((select auth.uid()))));
create policy "TBT admin manages law watch" on public.tbt_law_items for all to authenticated
  using ((select public.tbt_is_admin((select auth.uid())))) with check ((select public.tbt_is_admin((select auth.uid()))));

create policy "Members read writing standard" on public.tbt_standard for select to authenticated using ((select public.tbt_is_member((select auth.uid()))));
create policy "TBT admin manages writing standard" on public.tbt_standard for all to authenticated
  using ((select public.tbt_is_admin((select auth.uid())))) with check ((select public.tbt_is_admin((select auth.uid()))));

create policy "Members read sessions" on public.tbt_sessions for select to authenticated using ((select public.tbt_is_member((select auth.uid()))));
create policy "Deliverers start sessions" on public.tbt_sessions for insert to authenticated
  with check ((select public.tbt_can_deliver((select auth.uid()))));
create policy "Deliverers update sessions" on public.tbt_sessions for update to authenticated
  using ((select public.tbt_can_deliver((select auth.uid())))) with check ((select public.tbt_can_deliver((select auth.uid()))));
create policy "TBT admin deletes open sessions" on public.tbt_sessions for delete to authenticated
  using ((select public.tbt_is_admin((select auth.uid()))));

create policy "People read their own signatures, members read all" on public.tbt_signatures for select to authenticated
  using (user_id = (select auth.uid()) or (select public.tbt_is_member((select auth.uid()))));
create policy "People sign for themselves, deliverers record signatures" on public.tbt_signatures for insert to authenticated
  with check ((select public.tbt_can_deliver((select auth.uid())))
    or (user_id = (select auth.uid()) and public.tbt_talk_visible(talk_id, (select auth.uid()))));

create policy "Authors read Claude log" on public.tbt_ai_runs for select to authenticated using ((select public.tbt_can_author((select auth.uid()))));
create policy "Members read talk history" on public.tbt_talk_history for select to authenticated using ((select public.tbt_is_member((select auth.uid()))));

-- ===== Views =====
create view public.tbt_bank with (security_invoker = true) as
select t.id, t.number, t.title, t.status, t.audience_format, t.audience_groups, t.mandatory, t.area, t.season_tags,
       t.duration_minutes, t.current_version_id, t.last_run_at, t.review_due, t.updated_at,
       (v.approved_at is not null) as english_approved,
       coalesce((select array_agg(tr.language::text order by tr.language)
                   from public.tbt_talk_translations tr
                  where tr.version_id = t.current_version_id and tr.status = 'approved' and tr.language <> 'en'), '{}'::text[]) as approved_languages,
       (select min(s.month) from public.tbt_plan_slots s
         where s.talk_id = t.id and s.month >= date_trunc('month', now() at time zone 'Europe/London')::date) as needed_by
  from public.tbt_talks t
  left join public.tbt_talk_versions v on v.id = t.current_version_id
 where t.status in ('banked','approved','scheduled');

create view public.tbt_signing_progress with (security_invoker = true) as
with people as (
  select p.id, coalesce(p.user_types::text[], '{}'::text[]) as groups
    from public.profiles p
   where p.is_archived is not true and p.left_at is null
     and cardinality(coalesce(p.user_types::text[], '{}'::text[])) > 0
     and not public.tbt_is_shared_account(p.id)
), pairs as (
  select pe.id as user_id, pe.groups, t.id as talk_id, t.mandatory, t.audience_groups,
         exists (select 1 from public.tbt_signatures s where s.talk_id = t.id and s.version_id = t.current_version_id and s.user_id = pe.id) as signed
    from people pe
    join public.tbt_talks t on t.status = 'published' and t.audience_groups && pe.groups
), grp as (
  select unnest(array['driver','yard','office','management']) as group_key
), scoped as (
  select g.group_key, p.user_id, p.talk_id, p.mandatory, p.signed
    from grp g join pairs p on g.group_key = any(p.groups) and g.group_key = any(p.audience_groups)
  union all
  select 'all', p.user_id, p.talk_id, p.mandatory, p.signed from pairs p
), totals as (
  select group_key, count(*) as required_signoffs, count(*) filter (where signed) as recorded_signoffs,
         count(*) filter (where mandatory and not signed) as mandatory_outstanding
    from scoped group by group_key
), per_person as (
  select group_key, user_id, bool_and(signed) as all_signed from scoped group by group_key, user_id
), fully as (
  select group_key, count(*) filter (where all_signed) as people_fully_signed from per_person group by group_key
), headcount as (
  select g.group_key, count(*) as people from grp g join people pe on g.group_key = any(pe.groups) group by g.group_key
  union all
  select 'all', count(*) from people
), keys as (
  select group_key from grp union all select 'all'
)
select k.group_key,
       coalesce(h.people, 0)::integer as people,
       coalesce(t.required_signoffs, 0)::integer as required_signoffs,
       coalesce(t.recorded_signoffs, 0)::integer as recorded_signoffs,
       coalesce(f.people_fully_signed, 0)::integer as people_fully_signed,
       coalesce(t.mandatory_outstanding, 0)::integer as mandatory_outstanding
  from keys k
  left join headcount h using (group_key)
  left join totals t using (group_key)
  left join fully f using (group_key);

create view public.tbt_gaps with (security_invoker = true) as
select 'mandatory_unsigned'::text as gap_type, 'bad'::text as severity, t.id as talk_id, null::uuid as idea_id,
       t.number as talk_number, null::text as idea_code, t.title as label, null::date as due_month
  from public.tbt_talks t
 where t.status = 'published' and t.mandatory
   and not exists (select 1 from public.tbt_signatures s where s.talk_id = t.id)
union all
select 'plan_draft_needed', 'warn', coalesce(s.talk_id, i.talk_id), s.idea_id,
       coalesce(t.number, it.number), i.code, coalesce(t.title, it.title, i.topic, s.theme), s.month
  from public.tbt_plan_slots s
  left join public.tbt_talks t on t.id = s.talk_id
  left join public.tbt_ideas i on i.id = s.idea_id
  left join public.tbt_talks it on it.id = i.talk_id
 where s.month = (date_trunc('month', now() at time zone 'Europe/London') + interval '1 month')::date
   and (coalesce(t.status, it.status) is null or coalesce(t.status, it.status) in ('drafting','in_review'))
union all
select 'high_priority_idea', 'info', null::uuid, i.id, null::integer, i.code, i.topic, i.planned_month
  from public.tbt_ideas i
 where i.priority = 'high' and i.talk_id is null;

grant select on public.tbt_bank, public.tbt_signing_progress, public.tbt_gaps to authenticated, service_role;

-- ===== Starting data =====
insert into public.tbt_standard (version, active, sections, rules) values (1, true,
'[
 {"order":1,"name":"Header band","rule":"Dark green band \"CLEWS RECYCLING — TOOLBOX TALK\", then TBT number, language and date; audience on the right"},
 {"order":2,"name":"Title","rule":"\"TBT nn Title – Audience\" in green, with a rule underneath"},
 {"order":3,"name":"Duration and audience","rule":"\"Duration: approx. 10–15 minutes, at the start of shift\", plus the audience"},
 {"order":4,"name":"Why we are talking about this","rule":"Short intro, 3–5 bullets on the risk to our people, one closing line"},
 {"order":5,"name":"Key hazards","rule":"5–7 bullets naming the specific hazards in our work"},
 {"order":6,"name":"What we expect from you","rule":"2–4 sub-headed groups of practical do''s and don''ts; numbered steps for emergencies"},
 {"order":7,"name":"Key messages","rule":"Exactly 5 one-line messages people can remember"},
 {"order":8,"name":"Discussion questions","rule":"5 questions: at least one about our own site and one \"what would you do\" scenario"},
 {"order":9,"name":"Declaration","rule":"\"I have read, understood and will follow…\" with 10 Name/Sign/Date lines"},
 {"order":10,"name":"Footer","rule":"\"Clews Recycling | TBT-nn | Page x of y\". Two A4 pages maximum"}
]'::jsonb,
'[
 {"name":"Shared or separate","rule":"One shared talk when the hazard and main controls are the same, with Drivers and Yard sub-headings; separate numbered talks only when the setting, equipment and actions are mostly different"},
 {"name":"No repeats","rule":"Check the library and ideas bank before writing a new talk"},
 {"name":"Languages","rule":"English master first; Polish, Ukrainian and Romanian versions keep the same TBT number"}
]'::jsonb);

insert into public.tbt_settings (key, value) values
 ('models', '{"draft":"claude-opus-5-5","check":"claude-sonnet-5-5"}'::jsonb),
 ('company_profile', '{"name":"Clews Recycling","description":"A skip, RoRo and waste-recycling company in England with HGV drivers and yard staff. Many staff speak Polish, Ukrainian or Romanian as a first language.","responsible_person":"Jamie Clews"}'::jsonb),
 ('reminder_rules', '{}'::jsonb),
 ('ai_run_retention', '{"years":null,"note":"To be confirmed with the H&S adviser"}'::jsonb),
 ('shared_accounts', coalesce((select jsonb_agg(p.id::text) from public.profiles p where lower(p.email) = 'yard@clewsrecycling.co.uk'), '[]'::jsonb));

insert into public.tbt_role_grants (user_id, role)
select '09ee800b-b7b2-4c81-9eb5-9ec11c472516'::uuid, r
  from unnest(array['tbt_admin','tbt_approver','tbt_author','tbt_deliverer']::public.tbt_role[]) r
 where exists (select 1 from public.profiles where id = '09ee800b-b7b2-4c81-9eb5-9ec11c472516')
on conflict do nothing;
insert into public.tbt_role_grants (user_id, role)
select p.id, r
  from public.profiles p
  cross join unnest(array['tbt_author','tbt_deliverer']::public.tbt_role[]) r
 where 'management' = any(p.user_types) and p.is_archived is not true and p.left_at is null
on conflict do nothing;
