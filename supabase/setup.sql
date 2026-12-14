-- Journal app: cloud storage, sign-in and sharing.
-- Paste this whole file into Supabase → SQL Editor → New query, then click Run.
-- It is safe to run more than once.

-- ─── Tables ────────────────────────────────────────────────────────────────

create table if not exists public.journals (
  id          text primary key,
  owner_id    uuid not null default auth.uid() references auth.users on delete cascade,
  owner_email text default (auth.jwt() ->> 'email'),
  data        jsonb not null default '{}',   -- name, color, createdAt …
  updated_at  bigint not null,               -- client clock (ms), last writer wins
  deleted     boolean not null default false,
  synced_at   timestamptz not null default clock_timestamp()
);

create table if not exists public.entries (
  id          text primary key,
  journal_id  text,
  author_id   uuid not null default auth.uid() references auth.users on delete cascade,
  data        jsonb not null default '{}',   -- title, body, date, mood, place …
  updated_at  bigint not null,
  deleted     boolean not null default false,
  synced_at   timestamptz not null default clock_timestamp()
);
create index if not exists entries_journal on public.entries (journal_id);
create index if not exists entries_synced on public.entries (synced_at);

create table if not exists public.media (
  id          text primary key,
  entry_id    text not null,
  data        jsonb not null default '{}',   -- kind, caption, takenAt, type …
  path        text,                          -- object in the "media" storage bucket
  updated_at  bigint not null,
  deleted     boolean not null default false,
  synced_at   timestamptz not null default clock_timestamp()
);
create index if not exists media_entry on public.media (entry_id);
create index if not exists media_synced on public.media (synced_at);

-- People a journal is shared with (they sign in with this email address).
create table if not exists public.journal_members (
  journal_id text not null references public.journals on delete cascade,
  email      text not null,
  role       text not null default 'viewer' check (role in ('viewer', 'editor')),
  added_at   timestamptz not null default now(),
  primary key (journal_id, email)
);

-- Private links to a single entry: anyone with the link can read it.
create table if not exists public.entry_shares (
  token      text primary key default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  entry_id   text not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists entry_shares_entry on public.entry_shares (entry_id);

-- Invite-only: the one person who runs the app (see make_admin at the end) …
create table if not exists public.app_admins (
  user_id uuid primary key references auth.users on delete cascade
);
-- … and the email addresses they invited. Only these can create an account.
create table if not exists public.invites (
  email    text primary key check (email = lower(email)),
  added_at timestamptz not null default now()
);

-- Keep synced_at moving so other devices can ask "what changed since …".
create or replace function public.touch_synced_at() returns trigger language plpgsql as $$
begin new.synced_at := clock_timestamp(); return new; end $$;
drop trigger if exists touch on public.journals;
drop trigger if exists touch on public.entries;
drop trigger if exists touch on public.media;
create trigger touch before update on public.journals for each row execute function public.touch_synced_at();
create trigger touch before update on public.entries  for each row execute function public.touch_synced_at();
create trigger touch before update on public.media    for each row execute function public.touch_synced_at();

-- ─── Who may see what ──────────────────────────────────────────────────────

-- 'owner', 'editor', 'viewer' or null for the signed-in person.
create or replace function public.journal_role(j text) returns text
language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from journals where id = j and owner_id = auth.uid()) then 'owner'
    else (select role from journal_members
          where journal_id = j and lower(email) = lower(auth.jwt() ->> 'email'))
  end
$$;

create or replace function public.entry_role(e text) returns text
language sql stable security definer set search_path = public as $$
  select journal_role((select journal_id from entries where id = e))
$$;

create or replace function public.entry_is_shared(e text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from entry_shares s join entries x on x.id = s.entry_id
                 where s.entry_id = e and not x.deleted)
$$;

-- Is the signed-in person the app's admin (the only one who may invite)?
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_admins where user_id = auth.uid())
$$;
grant execute on function public.is_admin() to authenticated;

-- May the signed-in person share a journal with this email? The admin always
-- may (sharing invites them too). Anyone else only with people who already
-- have an account or were invited by the admin, so sharing is never a way in.
create or replace function public.can_share_with(e text) returns boolean
language sql stable security definer set search_path = public, auth as $$
  select is_admin()
      or exists (select 1 from invites where email = lower(e))
      or exists (select 1 from auth.users where lower(email) = lower(e))
$$;

alter table public.journals        enable row level security;
alter table public.entries         enable row level security;
alter table public.media           enable row level security;
alter table public.journal_members enable row level security;
alter table public.entry_shares    enable row level security;
alter table public.app_admins      enable row level security;
alter table public.invites         enable row level security;

drop policy if exists "read" on public.journals;
drop policy if exists "create" on public.journals;
drop policy if exists "change" on public.journals;
-- owner_id check first: a brand-new row is not yet visible to journal_role(), and
-- upserts (INSERT … ON CONFLICT) must also pass this policy for the new row.
create policy "read"   on public.journals for select to authenticated using (owner_id = auth.uid() or journal_role(id) is not null);
create policy "create" on public.journals for insert to authenticated with check (owner_id = auth.uid());
create policy "change" on public.journals for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "read" on public.entries;
drop policy if exists "create" on public.entries;
drop policy if exists "change" on public.entries;
create policy "read"   on public.entries for select to authenticated using (journal_role(journal_id) is not null);
create policy "create" on public.entries for insert to authenticated
  with check (author_id = auth.uid() and journal_role(journal_id) in ('owner', 'editor'));
create policy "change" on public.entries for update to authenticated
  using (journal_role(journal_id) in ('owner', 'editor'))
  with check (journal_role(journal_id) in ('owner', 'editor'));

drop policy if exists "read" on public.media;
drop policy if exists "create" on public.media;
drop policy if exists "change" on public.media;
create policy "read"   on public.media for select to authenticated using (entry_role(entry_id) is not null);
create policy "create" on public.media for insert to authenticated with check (entry_role(entry_id) in ('owner', 'editor'));
create policy "change" on public.media for update to authenticated
  using (entry_role(entry_id) in ('owner', 'editor')) with check (entry_role(entry_id) in ('owner', 'editor'));

drop policy if exists "owner manages" on public.journal_members;
drop policy if exists "member sees self" on public.journal_members;
create policy "owner manages" on public.journal_members for all to authenticated
  using (journal_role(journal_id) = 'owner')
  with check (journal_role(journal_id) = 'owner' and can_share_with(email));
create policy "member sees self" on public.journal_members for select to authenticated
  using (lower(email) = lower(auth.jwt() ->> 'email'));

drop policy if exists "owner manages" on public.entry_shares;
create policy "owner manages" on public.entry_shares for all to authenticated
  using (entry_role(entry_id) = 'owner') with check (entry_role(entry_id) = 'owner' and created_by = auth.uid());

-- ─── Photo and video storage ───────────────────────────────────────────────
-- Files live at media/<entry id>/<media id>.

insert into storage.buckets (id, name, public)
values ('media', 'media', false)
on conflict (id) do nothing;

drop policy if exists "journal media read" on storage.objects;
drop policy if exists "journal media write" on storage.objects;
drop policy if exists "journal media update" on storage.objects;
drop policy if exists "journal media delete" on storage.objects;
create policy "journal media read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'media' and (
    public.entry_role((storage.foldername(name))[1]) is not null
    or public.entry_is_shared((storage.foldername(name))[1])));
create policy "journal media write" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.entry_role((storage.foldername(name))[1]) in ('owner', 'editor'));
create policy "journal media update" on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.entry_role((storage.foldername(name))[1]) in ('owner', 'editor'));
create policy "journal media delete" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.entry_role((storage.foldername(name))[1]) in ('owner', 'editor'));

-- ─── Invite-only sign-up ───────────────────────────────────────────────────

-- Only the admin sees and changes the invite list (no policy on app_admins:
-- nobody can read or change it from the app, only here in the SQL Editor).
drop policy if exists "admin manages" on public.invites;
create policy "admin manages" on public.invites for all to authenticated
  using (is_admin()) with check (is_admin());
grant select, insert, update, delete on public.invites to authenticated;
revoke all on public.app_admins from anon, authenticated;

-- The invite list for Settings, with whether each person has signed up yet.
create or replace function public.list_invites()
returns table (email text, added_at timestamptz, joined boolean)
language sql stable security definer set search_path = public, auth as $$
  select i.email, i.added_at, exists (select 1 from auth.users u where lower(u.email) = i.email)
  from invites i where is_admin() order by i.added_at
$$;
grant execute on function public.list_invites() to authenticated;

-- When the admin shares a journal with someone, that invites them too.
create or replace function public.invite_shared() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if is_admin() then
    insert into invites (email) values (lower(new.email)) on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists invite_shared on public.journal_members;
create trigger invite_shared after insert or update on public.journal_members
  for each row execute function public.invite_shared();

-- The gate: Supabase refuses any new account (email or Google) whose email is
-- not on the invite list. Existing accounts are not affected.
create or replace function public.only_invited() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email is null or not exists (select 1 from public.invites where email = lower(new.email)) then
    raise exception 'Paul Remembers is invite-only: % was not invited', coalesce(new.email, 'this account');
  end if;
  return new;
end $$;
drop trigger if exists only_invited on auth.users;
create trigger only_invited before insert on auth.users
  for each row execute function public.only_invited();

-- Run once, as its own query, with the email you sign in with:
--   select make_admin('you@example.com');
-- It makes that account the admin and invites everyone it already shares with.
create or replace function public.make_admin(admin_email text) returns text
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid;
begin
  select id into uid from auth.users where lower(email) = lower(trim(admin_email));
  if uid is null then
    raise exception 'No account uses %. Check the spelling, or sign in to the app once first.', admin_email;
  end if;
  insert into app_admins (user_id) values (uid) on conflict do nothing;
  insert into invites (email)
    select distinct lower(m.email) from journal_members m join journals j on j.id = m.journal_id
    where j.owner_id = uid
  on conflict do nothing;
  return 'Done: ' || admin_email || ' can now invite people.';
end $$;
revoke execute on function public.make_admin(text) from public, anon, authenticated;

-- ─── Who wrote what (Version 3) ────────────────────────────────────────────

-- Everyone who wrote or changed an entry, in the order they joined in: the
-- person who wrote it first, then each new person who edits it. The server
-- keeps this list, so nobody's device can leave someone out.
alter table public.entries add column if not exists contributors uuid[] not null default '{}';
update public.entries set contributors = array[author_id] where contributors = '{}';

create or replace function public.add_contributor() returns trigger
language plpgsql as $$
declare
  me uuid := coalesce(auth.uid(), new.author_id);
  changed boolean := true;
begin
  if tg_op = 'UPDATE' then
    new.contributors := old.contributors;
    -- Only a real change counts: not a bookmark, not the same entry sent again,
    -- and not bringing a deleted entry back (whoever restores it didn't write it).
    changed := not old.deleted and ((old.data - 'bookmarked' - 'updatedAt' - 'contributors')
               is distinct from (new.data - 'bookmarked' - 'updatedAt' - 'contributors'));
  end if;
  new.contributors := coalesce(new.contributors, '{}');
  if not new.deleted and changed and not (me = any(new.contributors)) then
    new.contributors := new.contributors || me;
  end if;
  return new;
end $$;
drop trigger if exists contributors on public.entries;
create trigger contributors before insert or update on public.entries
  for each row execute function public.add_contributor();

-- Each person's name and icon (an emoji, or a coloured circle with their initial).
create table if not exists public.profiles (
  user_id    uuid primary key default auth.uid() references auth.users on delete cascade,
  name       text,
  icon       text,
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update on public.profiles to authenticated;

-- Read one shared entry by its link token, without signing in. 'by' is the
-- person who made the link (email, name and icon), shown as "Shared by".
-- It reads profiles, so it comes after that table.
create or replace function public.get_shared_entry(t text) returns json
language sql stable security definer set search_path = public, auth as $$
  select json_build_object(
    'id', e.id,
    'entry', e.data,
    'media', coalesce((select json_agg(json_build_object('id', m.id, 'data', m.data, 'path', m.path))
                       from media m where m.entry_id = e.id and not m.deleted), '[]'::json),
    'by', (select json_build_object('id', u.id, 'email', u.email, 'name', p.name, 'icon', p.icon)
           from auth.users u left join profiles p on p.user_id = u.id where u.id = s.created_by))
  from entry_shares s join entries e on e.id = s.entry_id
  where s.token = t and not e.deleted
$$;
grant execute on function public.get_shared_entry(text) to anon, authenticated;

-- list_people (the names and icons of the people you share journals with) is
-- near the end of this file.

-- ─── Admin page and invite requests ──────────────────────────
-- Admins see who uses the app, who shares what, and how much is stored.
-- Counts and dates only: nothing here reads what anyone wrote.

-- Someone asks the admin to invite a person they want to share a journal with.
create table if not exists public.invite_requests (
  journal_id   text not null references public.journals on delete cascade,
  email        text not null check (email = lower(email)),
  role         text not null default 'viewer' check (role in ('viewer', 'editor')),
  requested_by uuid not null default auth.uid() references auth.users on delete cascade,
  status       text not null default 'waiting' check (status in ('waiting', 'declined')),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  primary key (journal_id, email)
);
alter table public.invite_requests enable row level security;
-- The person who asked sees (and can cancel or clear) their own requests; admins see all.
drop policy if exists "asker or admin reads" on public.invite_requests;
drop policy if exists "asker or admin removes" on public.invite_requests;
create policy "asker or admin reads" on public.invite_requests for select to authenticated
  using (requested_by = auth.uid() or is_admin());
create policy "asker or admin removes" on public.invite_requests for delete to authenticated
  using (requested_by = auth.uid() or is_admin());
grant select, delete on public.invite_requests to authenticated;

-- Ask the admin to invite this person and share one of your journals with them.
create or replace function public.request_invite(j text, e text, r text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if journal_role(j) is distinct from 'owner' then
    raise exception 'Only the journal''s owner can share it.';
  end if;
  insert into invite_requests (journal_id, email, role, requested_by)
  values (j, lower(trim(e)), r, auth.uid())
  on conflict (journal_id, email) do update
    set role = excluded.role, requested_by = excluded.requested_by,
        status = 'waiting', created_at = now(), decided_at = null;
end $$;
grant execute on function public.request_invite(text, text, text) to authenticated;

create or replace function public.require_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Only admins can do this.'; end if;
end $$;

-- Approve: invite them and share the journal, in one step.
create or replace function public.approve_request(j text, e text) returns void
language plpgsql security definer set search_path = public as $$
declare req invite_requests;
begin
  perform require_admin();
  select * into req from invite_requests where journal_id = j and email = lower(e);
  if req is null then raise exception 'That request is gone. Someone may have cancelled it.'; end if;
  insert into invites (email) values (req.email) on conflict do nothing;
  insert into journal_members (journal_id, email, role) values (req.journal_id, req.email, req.role)
    on conflict (journal_id, email) do update set role = excluded.role;
  delete from invite_requests where journal_id = j and email = req.email;
end $$;
grant execute on function public.approve_request(text, text) to authenticated;

-- Decline: the person who asked sees "Declined" until they clear it.
create or replace function public.decline_request(j text, e text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_admin();
  update invite_requests set status = 'declined', decided_at = now()
  where journal_id = j and email = lower(e);
end $$;
grant execute on function public.decline_request(text, text) to authenticated;

-- Requests for the Admin page, with the journal's name and who asked.
create or replace function public.admin_requests()
returns table (journal_id text, journal_name text, journal_color text, email text, role text,
               requested_by uuid, status text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.journal_id, j.data ->> 'name', j.data ->> 'color', r.email, r.role, r.requested_by, r.status, r.created_at
  from invite_requests r join journals j on j.id = r.journal_id
  where is_admin() and not j.deleted
  order by r.created_at
$$;
grant execute on function public.admin_requests() to authenticated;

-- People an admin made inactive (see "Inactive people" near the end of this file).
create table if not exists public.inactive_people (
  user_id        uuid primary key references auth.users on delete cascade,
  inactivated_at timestamptz not null default now(),
  inactivated_by uuid default auth.uid(),
  memberships    jsonb not null default '[]'   -- the shared journals they were in, to put back
);
alter table public.inactive_people enable row level security;
revoke all on public.inactive_people from anon, authenticated;

-- Everyone with an account, plus invites nobody has used yet.
-- (Dropped first: Version 6 added "inactive", and a function's columns can't change in place.)
drop function if exists public.admin_people();
create or replace function public.admin_people()
returns table (user_id uuid, email text, name text, icon text, joined_at timestamptz,
               last_active timestamptz, admin boolean, blocked boolean, invited_at timestamptz,
               inactive boolean, inactivated_at timestamptz)
language sql stable security definer set search_path = public, auth as $$
  select u.id, u.email::text, p.name, p.icon, u.created_at,
         greatest(u.last_sign_in_at, (select max(s.updated_at) from auth.sessions s where s.user_id = u.id)),
         exists (select 1 from app_admins a where a.user_id = u.id),
         coalesce(u.banned_until > now(), false),
         (select i.added_at from invites i where i.email = lower(u.email)),
         x.user_id is not null, x.inactivated_at
  from auth.users u left join profiles p on p.user_id = u.id
  left join inactive_people x on x.user_id = u.id
  where is_admin()
  union all
  select null, i.email, null, null, null, null, false, false, i.added_at, false, null
  from invites i
  where is_admin() and not exists (select 1 from auth.users u where lower(u.email) = i.email)
$$;
grant execute on function public.admin_people() to authenticated;

-- Make someone an admin, or stop them being one (never yourself).
create or replace function public.admin_set_admin(uid uuid, make boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_admin();
  if uid = auth.uid() then raise exception 'You can''t change your own admin rights.'; end if;
  if make then insert into app_admins (user_id) values (uid) on conflict do nothing;
  else delete from app_admins where user_id = uid; end if;
end $$;
grant execute on function public.admin_set_admin(uuid, boolean) to authenticated;

-- Block someone from signing in (nothing is deleted), or let them back in.
create or replace function public.admin_set_blocked(uid uuid, block boolean) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  perform require_admin();
  if uid = auth.uid() then raise exception 'You can''t block yourself.'; end if;
  if block and exists (select 1 from app_admins where user_id = uid) then
    raise exception 'Remove their admin rights first.';
  end if;
  update auth.users set banned_until = case when block then timestamptz '2999-01-01' else null end where id = uid;
  -- Signed out everywhere, so a block takes effect within the hour.
  if block then delete from auth.sessions where user_id = uid; end if;
end $$;
grant execute on function public.admin_set_blocked(uuid, boolean) to authenticated;

-- Every shared journal and who it is shared with.
create or replace function public.admin_shares()
returns table (journal_id text, journal_name text, journal_color text, owner_id uuid, email text, role text)
language sql stable security definer set search_path = public as $$
  select j.id, j.data ->> 'name', j.data ->> 'color', j.owner_id, m.email, m.role
  from journal_members m join journals j on j.id = m.journal_id
  where is_admin() and not j.deleted
  order by lower(j.data ->> 'name'), m.added_at
$$;
grant execute on function public.admin_shares() to authenticated;

-- Admins can take someone off any shared journal.
create or replace function public.admin_remove_member(j text, e text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_admin();
  delete from journal_members where journal_id = j and lower(email) = lower(e);
end $$;
grant execute on function public.admin_remove_member(text, text) to authenticated;

-- How much each journal holds: counts, storage and when it last changed.
create or replace function public.admin_usage()
returns table (journal_id text, journal_name text, journal_color text, owner_id uuid,
               entries bigint, photos bigint, videos bigint, voice bigint, bytes bigint, last_updated timestamptz)
language sql stable security definer set search_path = public, storage as $$
  select j.id, j.data ->> 'name', j.data ->> 'color', j.owner_id,
         (select count(*) from entries e where e.journal_id = j.id and not e.deleted),
         coalesce(m.photos, 0), coalesce(m.videos, 0), coalesce(m.voice, 0), coalesce(m.bytes, 0),
         greatest(j.synced_at, (select max(e.synced_at) from entries e where e.journal_id = j.id))
  from journals j
  left join lateral (
    select count(*) filter (where x.data ->> 'kind' = 'photo') photos,
           count(*) filter (where x.data ->> 'kind' = 'video') videos,
           count(*) filter (where x.data ->> 'kind' = 'audio') voice,
           sum(coalesce((o.metadata ->> 'size')::bigint, 0)) bytes
    from entries e join media x on x.entry_id = e.id and not x.deleted
    left join storage.objects o on o.bucket_id = 'media' and o.name = x.path
    where e.journal_id = j.id and not e.deleted
  ) m on true
  where is_admin() and not j.deleted
  order by 10 desc nulls last
$$;
grant execute on function public.admin_usage() to authenticated;

-- Totals for the whole app, and space used against the free plan.
create or replace function public.admin_totals()
returns table (people bigint, journals bigint, entries bigint, entries_this_week bigint, file_bytes bigint, db_bytes bigint)
language sql stable security definer set search_path = public, auth, storage as $$
  select (select count(*) from auth.users),
         (select count(*) from journals where not deleted),
         (select count(*) from entries where not deleted),
         (select count(*) from entries where not deleted and synced_at > now() - interval '7 days'
            and (data ->> 'createdAt') ~ '^[0-9]+$' and (data ->> 'createdAt')::bigint > (extract(epoch from now() - interval '7 days') * 1000)::bigint),
         (select coalesce(sum((metadata ->> 'size')::bigint), 0) from storage.objects where bucket_id = 'media'),
         pg_database_size(current_database())
  where is_admin()
$$;
grant execute on function public.admin_totals() to authenticated;

-- ─── Invite emails sent by the app (Version 4) ──────────────────────────────
-- The send-invite function (supabase/functions/send-invite) asks here before
-- every email: is the signed-in person allowed to invite this address, and
-- have they sent fewer than 20 today? Each send is written down.
create table if not exists public.invite_sends (
  id         bigint generated always as identity primary key,
  sender     uuid not null references auth.users on delete cascade,
  email      text not null,
  journal_id text,
  sent_at    timestamptz not null default now()
);
create index if not exists invite_sends_sender on public.invite_sends (sender, sent_at);
alter table public.invite_sends enable row level security;
revoke all on public.invite_sends from anon, authenticated;

-- j = the journal being shared (its owner may invite its members), or null for
-- an invite to the app itself (admins only, to someone on the invite list).
-- Returns the sender's own email, for the copy and for replies.
create or replace function public.claim_invite_send(e text, j text) returns text
language plpgsql security definer set search_path = public, auth as $$
declare
  me text;
begin
  select email into me from auth.users where id = auth.uid();
  if me is null then raise exception 'Please sign in again, then send the invite.'; end if;
  if j is not null then
    if coalesce(journal_role(j), '') <> 'owner'
       or not exists (select 1 from journal_members where journal_id = j and lower(email) = lower(e)) then
      raise exception 'You can only send invites for your own journals, to people you shared them with.';
    end if;
  elsif not is_admin() or not exists (select 1 from invites where email = lower(e)) then
    raise exception 'Only an admin can invite someone to the app.';
  end if;
  if (select count(*) from invite_sends where sender = auth.uid() and sent_at > now() - interval '1 day') >= 20 then
    raise exception 'You can send up to 20 invites a day. Please try again tomorrow.';
  end if;
  insert into invite_sends (sender, email, journal_id) values (auth.uid(), lower(e), j);
  return me;
end $$;
revoke execute on function public.claim_invite_send(text, text) from public, anon;
grant execute on function public.claim_invite_send(text, text) to authenticated;

-- ─── Reactions ─────────────────────────────────────────────────────────────
-- Emoji reactions on entries in shared journals. Everyone who can read the
-- journal (Can read or Can edit) may add and remove their own reactions.
create table if not exists public.reactions (
  entry_id   text not null,
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  emoji      text not null,
  created_at timestamptz not null default now(),
  primary key (entry_id, user_id, emoji)
);
-- The emojis people can pick (keep in step with REACTIONS in src/cloud/reactions.ts).
-- Dropped and added again so running this file updates the list.
alter table public.reactions drop constraint if exists reactions_emoji_check;
alter table public.reactions add constraint reactions_emoji_check check (emoji in (
  '❤️', '😂', '😮', '😢', '👍', '👎', '🙏', '🥰', '🎉', '👏', '🤗', '🔥', '😍', '🤔', '🧚', '🍺', '🍷', '🏖️', '🌅', '🌄', '💃', '🎶'));
alter table public.reactions enable row level security;
drop policy if exists "read" on public.reactions;
drop policy if exists "add own" on public.reactions;
drop policy if exists "remove own" on public.reactions;
create policy "read" on public.reactions for select to authenticated
  using (entry_role(entry_id) is not null);
create policy "add own" on public.reactions for insert to authenticated
  with check (user_id = auth.uid() and entry_role(entry_id) is not null);
create policy "remove own" on public.reactions for delete to authenticated
  using (user_id = auth.uid());
grant select, insert, delete on public.reactions to authenticated;

-- When a journal is no longer shared with anyone, its reactions go too.
create or replace function public.clear_reactions() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from journal_members where journal_id = old.journal_id) then
    delete from reactions where entry_id in (select id from entries where journal_id = old.journal_id);
  end if;
  return null;
end $$;
drop trigger if exists clear_reactions on public.journal_members;
create trigger clear_reactions after delete on public.journal_members
  for each row execute function public.clear_reactions();

-- ─── Comments ──────────────────────────────────────────────────────────────
-- Comments on entries in shared journals. Everyone who can read the journal
-- (Can read or Can edit) may write comments, and change or delete their own.
-- The journal's owner may also delete anyone's comment.
create table if not exists public.comments (
  id         uuid primary key default gen_random_uuid(),
  entry_id   text not null,
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  body       text not null check (length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  edited_at  timestamptz
);
create index if not exists comments_entry on public.comments (entry_id, created_at);
alter table public.comments enable row level security;
drop policy if exists "read" on public.comments;
drop policy if exists "add own" on public.comments;
drop policy if exists "change own" on public.comments;
drop policy if exists "remove own or as owner" on public.comments;
create policy "read" on public.comments for select to authenticated
  using (entry_role(entry_id) is not null);
create policy "add own" on public.comments for insert to authenticated
  with check (user_id = auth.uid() and entry_role(entry_id) is not null);
create policy "change own" on public.comments for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and entry_role(entry_id) is not null);
create policy "remove own or as owner" on public.comments for delete to authenticated
  using (user_id = auth.uid() or entry_role(entry_id) = 'owner');
-- Only the words can be changed; the database notes when.
revoke update on public.comments from authenticated;
grant select, insert, delete on public.comments to authenticated;
grant update (body) on public.comments to authenticated;

create or replace function public.comment_edited() returns trigger
language plpgsql as $$
begin
  if new.body is distinct from old.body then new.edited_at := now(); end if;
  return new;
end $$;
drop trigger if exists comment_edited on public.comments;
create trigger comment_edited before update on public.comments
  for each row execute function public.comment_edited();

-- When a journal is no longer shared with anyone, its comments go too (like reactions).
create or replace function public.clear_comments() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from journal_members where journal_id = old.journal_id) then
    delete from comments where entry_id in (select id from entries where journal_id = old.journal_id);
  end if;
  return null;
end $$;
drop trigger if exists clear_comments on public.journal_members;
create trigger clear_comments after delete on public.journal_members
  for each row execute function public.clear_comments();

-- ─── V5: "Opened" and "Leave" for shared journals ─────────────────────────
-- When someone first opens a journal shared with them, so the owner sees "Opened".
alter table public.journal_members add column if not exists opened_at timestamptz;
create or replace function public.mark_journal_opened(j text) returns void
language sql security definer set search_path = public as $$
  update journal_members set opened_at = now()
  where journal_id = j and lower(email) = lower(auth.jwt() ->> 'email') and opened_at is null
$$;
revoke execute on function public.mark_journal_opened(text) from public, anon;
grant execute on function public.mark_journal_opened(text) to authenticated;

-- Anyone can leave a journal shared with them (the owner can share it again).
drop policy if exists "member leaves" on public.journal_members;
create policy "member leaves" on public.journal_members for delete to authenticated
  using (lower(email) = lower(auth.jwt() ->> 'email'));

-- ─── Admin settings ────────────────────────────────────────────────────────
-- "Keep deleted things for": 7, 15 or 30 days (Admin page). Every wait uses it:
-- Recently deleted, an inactive person's journals, and nightly database copies.
-- It counts from when each thing was deleted, so a change applies to
-- everything already waiting.
create table if not exists public.app_settings (key text primary key, value jsonb not null);
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
insert into public.app_settings (key, value) values ('keep_days', '30') on conflict (key) do nothing;

create or replace function public.keep_days() returns integer
language sql stable security definer set search_path = public as $$
  select coalesce((select (value #>> '{}')::integer from app_settings where key = 'keep_days'), 30)
$$;
grant execute on function public.keep_days() to authenticated;
create or replace function public.keep_interval() returns interval
language sql stable as $$ select make_interval(days => public.keep_days()) $$;


-- Admins change it on the Admin page. Shortening it means things already
-- waiting longer than the new number of days go the next night.
create or replace function public.admin_set_keep_days(d integer) returns void
language plpgsql security definer set search_path = public as $$
declare was integer := keep_days();
begin
  perform require_admin();
  if d not in (7, 15, 30) then raise exception 'Choose 7, 15 or 30 days.'; end if;
  insert into app_settings (key, value) values ('keep_days', to_jsonb(d))
    on conflict (key) do update set value = excluded.value;
  perform log_activity('keep_days', null, null, format('Keep deleted things for %s days (was %s)', d, was));
end $$;
grant execute on function public.admin_set_keep_days(integer) to authenticated;

-- ─── Activity log ─────────────────────────────────────────────────────────
-- What happened, who did it and whether it worked: restores, "Delete now",
-- the nightly clean-up, restores from a backup, inactivating people and other
-- admin changes, plus anything that failed in the app. Admins read it on the
-- Admin page. Each line is kept for a year.
create table if not exists public.activity_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      uuid default auth.uid(),     -- empty = the nightly job
  action     text not null,
  person     uuid,                        -- who it was about, if anyone
  journal_id text,
  detail     text,
  ok         boolean not null default true
);
create index if not exists activity_log_at on public.activity_log (at);
alter table public.activity_log enable row level security;
revoke all on public.activity_log from anon, authenticated;

create or replace function public.log_activity(a text, who uuid, j text, d text, ok boolean default true) returns void
language sql security definer set search_path = public as $$
  insert into activity_log (action, person, journal_id, detail, ok) values (a, who, j, left(d, 500), ok)
$$;
revoke execute on function public.log_activity(text, uuid, text, text, boolean) from public, anon, authenticated;

-- The app reports a restore or admin step that failed (a failed step undoes
-- everything it did, its own log line included, so the app sends this one).
create or replace function public.log_failure(a text, j text, d text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  -- At most 50 a day from one person, so it can't fill up.
  if (select count(*) from activity_log where actor = auth.uid() and not ok and at > now() - interval '1 day') >= 50 then return; end if;
  insert into activity_log (action, journal_id, detail, ok) values (left(a, 40), left(j, 100), left(d, 500), false);
end $$;
revoke execute on function public.log_failure(text, text, text) from public, anon;
grant execute on function public.log_failure(text, text, text) to authenticated;

-- ─── Recently deleted (30 days) ────────────────────────────────────────────
-- A delete hides a journal, entry, photo, video or recording instead of wiping
-- it. A copy of what it held waits here for 30 days, so its owner (or an
-- editor of the journal) can bring it back from Settings → Recently deleted.
-- After 30 days the nightly backup job (.github/workflows/nightly-backup.yml)
-- removes the copy and the file in storage for good.
create table if not exists public.trash (
  kind       text not null check (kind in ('journal', 'entry', 'media')),
  id         text not null,
  journal_id text,                 -- the journal it was in when it was deleted
  entry_id   text,                 -- media only
  data       jsonb not null default '{}',
  path       text,                 -- media only: its file in the "media" bucket
  deleted_at timestamptz not null default now(),
  deleted_by uuid default auth.uid(),
  primary key (kind, id)
);
-- Set when the restore job put it here from a nightly backup (that night's date).
alter table public.trash add column if not exists from_backup date;
create index if not exists trash_journal on public.trash (journal_id);
create index if not exists trash_entry on public.trash (entry_id);
alter table public.trash enable row level security;
drop policy if exists "read" on public.trash;
-- A deleted journal: its owner. A deleted entry or file: the journal's owner and editors.
create policy "read" on public.trash for select to authenticated
  using (deleted_at > now() - keep_interval()
         and case when kind = 'journal' then journal_role(journal_id) = 'owner'
                  else journal_role(journal_id) in ('owner', 'editor') end);
revoke all on public.trash from anon, authenticated;
grant select on public.trash to authenticated;

-- Copy a row into the trash as it is deleted (the app blanks its data), and
-- take it out of the trash if it comes back some other way (e.g. a restore
-- from a downloaded backup).
create or replace function public.keep_in_trash() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  k text := case tg_table_name when 'journals' then 'journal' when 'entries' then 'entry' else 'media' end;
  o jsonb := to_jsonb(old);
begin
  if new.deleted and not old.deleted then
    insert into trash (kind, id, journal_id, entry_id, data, path, deleted_at, deleted_by)
    values (k, old.id,
            case k when 'journal' then old.id
                   when 'entry' then o ->> 'journal_id'
                   else (select journal_id from entries where id = o ->> 'entry_id') end,
            o ->> 'entry_id', old.data, o ->> 'path', now(), auth.uid())
    on conflict (kind, id) do update
      set journal_id = excluded.journal_id, entry_id = excluded.entry_id, data = excluded.data,
          path = excluded.path, deleted_at = excluded.deleted_at, deleted_by = excluded.deleted_by, from_backup = null;
  elsif old.deleted and not new.deleted then
    delete from trash where kind = k and id = old.id;
  end if;
  return new;
end $$;
drop trigger if exists keep_in_trash on public.journals;
drop trigger if exists keep_in_trash on public.entries;
drop trigger if exists keep_in_trash on public.media;
create trigger keep_in_trash before update of deleted on public.journals for each row execute function public.keep_in_trash();
create trigger keep_in_trash before update of deleted on public.entries  for each row execute function public.keep_in_trash();
create trigger keep_in_trash before update of deleted on public.media    for each row execute function public.keep_in_trash();

-- Now, in the app's own clock (milliseconds), so every device takes the restored copy.
create or replace function public.now_ms() returns bigint
language sql volatile as $$ select (extract(epoch from clock_timestamp()) * 1000)::bigint $$;

-- Bring back one entry with its photos, videos and recordings (only those still
-- in its list, and only if their file is still in storage).
create or replace function public.restore_entry_row(e text) returns void
language plpgsql security definer set search_path = public as $$
declare t trash;
begin
  select * into t from trash where kind = 'entry' and id = e;
  if not found then return; end if;
  update media m set data = x.data, path = x.path, deleted = false, updated_at = now_ms()
    from trash x
   where x.kind = 'media' and x.id = m.id and x.entry_id = e and m.deleted
     and x.id in (select jsonb_array_elements_text(coalesce(t.data -> 'mediaIds', '[]')))
     and exists (select 1 from storage.objects o where o.bucket_id = 'media' and o.name = x.path);
  update entries set data = t.data, journal_id = t.journal_id, deleted = false, updated_at = now_ms() where id = e;
  -- (A deleted one leaves the trash by itself; an earlier version from a backup doesn't.)
  delete from trash where kind = 'entry' and id = e;
end $$;
revoke execute on function public.restore_entry_row(text) from public, anon, authenticated;

create or replace function public.restore_deleted(k text, i text) returns void
language plpgsql security definer set search_path = public as $$
declare t trash; e record;
begin
  select * into t from trash where kind = k and id = i and deleted_at > now() - keep_interval();
  if not found then raise exception 'It is no longer in Recently deleted.'; end if;
  if k = 'journal' then
    if journal_role(i) is distinct from 'owner' then raise exception 'Only the journal''s owner can bring it back.'; end if;
    update journals set data = t.data, deleted = false, updated_at = now_ms() where id = i;
    delete from trash where kind = 'journal' and id = i;
    -- Its entries that went with it (deleted up to an hour before it, or after).
    for e in select id from trash where kind = 'entry' and journal_id = i and deleted_at >= t.deleted_at - interval '1 hour' loop
      perform restore_entry_row(e.id);
    end loop;
  elsif k = 'entry' then
    if coalesce(journal_role(t.journal_id), '') not in ('owner', 'editor') then raise exception 'You can''t change that journal.'; end if;
    if exists (select 1 from journals where id = t.journal_id and deleted) then
      if journal_role(t.journal_id) <> 'owner' then raise exception 'Its journal was deleted.'; end if;
      update journals set data = coalesce((select data from trash where kind = 'journal' and id = t.journal_id), data),
                          deleted = false, updated_at = now_ms() where id = t.journal_id;
    end if;
    perform restore_entry_row(i);
  else
    raise exception 'Only journals and entries can be brought back here.';
  end if;
end $$;
revoke execute on function public.restore_deleted(text, text) from public, anon;
grant execute on function public.restore_deleted(text, text) to authenticated;

-- "Delete now": wipe the waiting copy straight away. Its files go that night.
create or replace function public.erase_deleted(k text, i text) returns void
language plpgsql security definer set search_path = public as $$
declare t trash; entry_ids text[];
begin
  select * into t from trash where kind = k and id = i;
  if not found then return; end if;
  if (k = 'journal' and journal_role(i) is distinct from 'owner')
     or (k <> 'journal' and coalesce(journal_role(t.journal_id), '') not in ('owner', 'editor')) then
    raise exception 'You can''t change that journal.';
  end if;
  entry_ids := case k when 'journal' then array(select id from trash where kind = 'entry' and journal_id = i and deleted_at >= t.deleted_at - interval '1 hour')
                      when 'entry' then array[i] else array[]::text[] end;
  update trash set data = '{}', deleted_at = now() - (keep_interval() + interval '1 day')
   where kind = 'media' and (entry_id = any(entry_ids) or (k = 'media' and id = i));
  delete from trash where (kind = 'entry' and id = any(entry_ids)) or (k = 'journal' and kind = 'journal' and id = i);
end $$;
revoke execute on function public.erase_deleted(text, text) from public, anon;
grant execute on function public.erase_deleted(text, text) to authenticated;

-- For the nightly job only (it signs in with the database password, not as a
-- person): files whose 30 days are up, then clearing those copies.
create or replace function public.trash_files_to_remove() returns setof text
language sql stable security definer set search_path = public as $$
  select t.path from trash t join media m on m.id = t.id and m.deleted
   where t.kind = 'media' and t.path is not null and t.deleted_at <= now() - keep_interval()
$$;
create or replace function public.empty_old_trash() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from trash where deleted_at <= now() - keep_interval();
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.trash_files_to_remove() from public, anon, authenticated;
revoke execute on function public.empty_old_trash() from public, anon, authenticated;

-- ─── Bringing things back from a nightly backup ───────────────────────────
-- The "Restore from nightly backup" job (.github/workflows/restore-from-backup.yml)
-- loads one night's journals, entries and photo details into backup_stage, puts
-- any missing files back in storage, then calls stage_backup. Everything that
-- was in the backup but is deleted now (or, if asked, changed since) appears
-- in Settings → Recently deleted, marked "From the backup of <date>", where
-- its owner chooses what to bring back. Nothing is changed until they do.
create table if not exists public.backup_stage (kind text not null, row jsonb not null);
alter table public.backup_stage enable row level security;
revoke all on public.backup_stage from anon, authenticated;

-- Files the staged photos, videos and recordings need that storage no longer has.
create or replace function public.backup_files_missing() returns setof text
language sql stable security definer set search_path = public as $$
  select distinct s.row ->> 'path' from backup_stage s
    left join media m on m.id = s.row ->> 'id'
   where s.kind = 'media' and s.row ->> 'path' is not null and coalesce(m.deleted, true)
     and not exists (select 1 from storage.objects o where o.bucket_id = 'media' and o.name = s.row ->> 'path')
$$;

create or replace function public.stage_backup(night date, include_changed boolean) returns text
language plpgsql security definer set search_path = public as $$
declare nj int; ne int; nm int;
begin
  -- Rows the online database no longer has at all come back as deleted ones first.
  insert into journals (id, owner_id, owner_email, data, updated_at, deleted)
    select row ->> 'id', (row ->> 'owner_id')::uuid, row ->> 'owner_email', '{}', (row ->> 'updated_at')::bigint, true
      from backup_stage where kind = 'journal'
         and exists (select 1 from auth.users u where u.id = (row ->> 'owner_id')::uuid)
    on conflict (id) do nothing;
  insert into entries (id, journal_id, author_id, data, updated_at, deleted)
    select row ->> 'id', row ->> 'journal_id', (row ->> 'author_id')::uuid, '{}', (row ->> 'updated_at')::bigint, true
      from backup_stage where kind = 'entry'
         and exists (select 1 from auth.users u where u.id = (row ->> 'author_id')::uuid)
    on conflict (id) do nothing;
  insert into media (id, entry_id, data, path, updated_at, deleted)
    select row ->> 'id', row ->> 'entry_id', '{}', row ->> 'path', (row ->> 'updated_at')::bigint, true
      from backup_stage where kind = 'media'
    on conflict (id) do nothing;

  insert into trash (kind, id, journal_id, entry_id, data, path, deleted_at, deleted_by, from_backup)
    select 'journal', j.id, j.id, null, s.row -> 'data', null, now(), null, night
      from backup_stage s join journals j on j.id = s.row ->> 'id'
     where s.kind = 'journal' and j.deleted and not (s.row ->> 'deleted')::boolean
    on conflict (kind, id) do nothing;
  get diagnostics nj = row_count;
  insert into trash (kind, id, journal_id, entry_id, data, path, deleted_at, deleted_by, from_backup)
    select 'entry', e.id, s.row ->> 'journal_id', null, s.row -> 'data', null, now(), null, night
      from backup_stage s join entries e on e.id = s.row ->> 'id'
     where s.kind = 'entry' and not (s.row ->> 'deleted')::boolean
       and (e.deleted or (include_changed and e.data is distinct from s.row -> 'data'))
    on conflict (kind, id) do nothing;
  get diagnostics ne = row_count;
  insert into trash (kind, id, journal_id, entry_id, data, path, deleted_at, deleted_by, from_backup)
    select 'media', m.id, e.journal_id, s.row ->> 'entry_id', s.row -> 'data', s.row ->> 'path', now(), null, night
      from backup_stage s join media m on m.id = s.row ->> 'id'
      left join entries e on e.id = s.row ->> 'entry_id'
     where s.kind = 'media' and m.deleted and not (s.row ->> 'deleted')::boolean
    on conflict (kind, id) do nothing;
  get diagnostics nm = row_count;
  delete from backup_stage;
  return format('%s journals, %s entries and %s photos, videos or recordings put in Recently deleted', nj, ne, nm);
end $$;
revoke execute on function public.backup_files_missing() from public, anon, authenticated;
revoke execute on function public.stage_backup(date, boolean) from public, anon, authenticated;

-- ─── Version 6: a journal is restored whole ───────────────────────────────
-- A journal's sharing (who it's shared with, and private entry links),
-- comments and reactions belong to it. They go to Recently deleted and the
-- nightly backup with it, and come back with it.

-- Comments and reactions are no longer wiped when a journal stops being
-- shared. They stay with their entries (hidden while the journal isn't
-- shared) and go only when the entry is deleted for good.
drop trigger if exists clear_reactions on public.journal_members;
drop trigger if exists clear_comments on public.journal_members;

-- What it carried besides its own row: {"members": [...], "links": [...]}.
alter table public.trash add column if not exists extra jsonb not null default '{}';

-- Sharing that ends is kept here for 30 days, so a journal deleted right after
-- (the app stops sharing first) can bring it back.
create table if not exists public.removed_shares (
  kind       text not null check (kind in ('member', 'link')),
  journal_id text,
  entry_id   text,
  row        jsonb not null,
  removed_at timestamptz not null default now()
);
create index if not exists removed_shares_journal on public.removed_shares (journal_id, removed_at);
create index if not exists removed_shares_entry on public.removed_shares (entry_id, removed_at);
alter table public.removed_shares enable row level security;
revoke all on public.removed_shares from anon, authenticated;

create or replace function public.remember_removed_share() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'journal_members' then
    insert into removed_shares (kind, journal_id, row) values ('member', old.journal_id, to_jsonb(old));
  else
    insert into removed_shares (kind, entry_id, journal_id, row)
    values ('link', old.entry_id, (select journal_id from entries where id = old.entry_id), to_jsonb(old));
  end if;
  return null;
end $$;
drop trigger if exists remember_removed_share on public.journal_members;
drop trigger if exists remember_removed_share on public.entry_shares;
create trigger remember_removed_share after delete on public.journal_members for each row execute function public.remember_removed_share();
create trigger remember_removed_share after delete on public.entry_shares    for each row execute function public.remember_removed_share();

-- The sharing a journal has, or had until up to an hour before `at`.
create or replace function public.journal_sharing(j text, at timestamptz) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'members', coalesce((select jsonb_agg(distinct x) from (
        select to_jsonb(m) x from journal_members m where m.journal_id = j
        union all
        select r.row from removed_shares r where r.kind = 'member' and r.journal_id = j and r.removed_at >= at - interval '1 hour') s), '[]'),
    'links', coalesce((select jsonb_agg(distinct x) from (
        select to_jsonb(l) x from entry_shares l join entries e on e.id = l.entry_id where e.journal_id = j
        union all
        select r.row from removed_shares r where r.kind = 'link' and r.journal_id = j and r.removed_at >= at - interval '1 hour') s), '[]'))
$$;
revoke execute on function public.journal_sharing(text, timestamptz) from public, anon, authenticated;

-- keep_in_trash, now also keeping a deleted journal's sharing.
create or replace function public.keep_in_trash() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  k text := case tg_table_name when 'journals' then 'journal' when 'entries' then 'entry' else 'media' end;
  o jsonb := to_jsonb(old);
begin
  if new.deleted and not old.deleted then
    insert into trash (kind, id, journal_id, entry_id, data, path, deleted_at, deleted_by, extra)
    values (k, old.id,
            case k when 'journal' then old.id
                   when 'entry' then o ->> 'journal_id'
                   else (select journal_id from entries where id = o ->> 'entry_id') end,
            o ->> 'entry_id', old.data, o ->> 'path', now(), auth.uid(),
            case when k = 'journal' then journal_sharing(old.id, now()) else '{}' end)
    on conflict (kind, id) do update
      set journal_id = excluded.journal_id, entry_id = excluded.entry_id, data = excluded.data,
          path = excluded.path, deleted_at = excluded.deleted_at, deleted_by = excluded.deleted_by,
          from_backup = null, extra = excluded.extra;
  elsif old.deleted and not new.deleted then
    delete from trash where kind = k and id = old.id;
  end if;
  return new;
end $$;

-- Put a journal's sharing back: the same people with the same Can read / Can
-- edit, and its private entry links. Anyone shared with it since keeps theirs.
create or replace function public.restore_sharing(j text, extra jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into journal_members (journal_id, email, role, added_at, opened_at)
    select j, lower(m ->> 'email'), coalesce(m ->> 'role', 'viewer'),
           coalesce((m ->> 'added_at')::timestamptz, now()), (m ->> 'opened_at')::timestamptz
      from jsonb_array_elements(coalesce(extra -> 'members', '[]')) m
     where m ->> 'email' is not null
       and not exists (select 1 from inactive_people x join auth.users u on u.id = x.user_id
                        where lower(u.email) = lower(m ->> 'email'))
    on conflict (journal_id, email) do nothing;
  insert into entry_shares (token, entry_id, created_by, created_at)
    select l ->> 'token', l ->> 'entry_id', (l ->> 'created_by')::uuid, coalesce((l ->> 'created_at')::timestamptz, now())
      from jsonb_array_elements(coalesce(extra -> 'links', '[]')) l
     where exists (select 1 from entries e where e.id = l ->> 'entry_id' and e.journal_id = j)
    on conflict (token) do nothing;
end $$;
revoke execute on function public.restore_sharing(text, jsonb) from public, anon, authenticated;

-- Bring back a journal whole (whoever asks; restore_deleted checks first).
create or replace function public.restore_journal(i text) returns void
language plpgsql security definer set search_path = public as $$
declare t trash; e record;
begin
  select * into t from trash where kind = 'journal' and id = i;
  if not found then return; end if;
  update journals set data = t.data, deleted = false, updated_at = now_ms() where id = i;
  delete from trash where kind = 'journal' and id = i;
  -- Its entries that went with it (deleted up to an hour before it, or after).
  for e in select id from trash where kind = 'entry' and journal_id = i and deleted_at >= t.deleted_at - interval '1 hour' loop
    perform restore_entry_row(e.id);
  end loop;
  -- Then its sharing (after the entries, so their private links find them).
  perform restore_sharing(i, t.extra);
end $$;
revoke execute on function public.restore_journal(text) from public, anon, authenticated;

create or replace function public.restore_deleted(k text, i text) returns void
language plpgsql security definer set search_path = public as $$
declare t trash;
begin
  select * into t from trash where kind = k and id = i and deleted_at > now() - keep_interval();
  if not found then raise exception 'It is no longer in Recently deleted.'; end if;
  if k = 'journal' then
    if journal_role(i) is distinct from 'owner' then raise exception 'Only the journal''s owner can bring it back.'; end if;
    perform restore_journal(i);
  elsif k = 'entry' then
    if coalesce(journal_role(t.journal_id), '') not in ('owner', 'editor') then raise exception 'You can''t change that journal.'; end if;
    if exists (select 1 from journals where id = t.journal_id and deleted) then
      if journal_role(t.journal_id) <> 'owner' then raise exception 'Its journal was deleted.'; end if;
      update journals set data = coalesce((select data from trash where kind = 'journal' and id = t.journal_id), data),
                          deleted = false, updated_at = now_ms() where id = t.journal_id;
    end if;
    perform restore_entry_row(i);
  else
    raise exception 'Only journals and entries can be brought back here.';
  end if;
  perform log_activity('restore', null, t.journal_id,
    case k when 'journal' then 'Journal' else 'Entry' end
    || case when t.from_backup is not null then ' from the backup of ' || t.from_backup else ' from Recently deleted' end);
end $$;
revoke execute on function public.restore_deleted(text, text) from public, anon;
grant execute on function public.restore_deleted(text, text) to authenticated;

-- Comments and reactions on entries that are deleted for good.
create or replace function public.forget_entry_talk(ids text[]) returns void
language sql security definer set search_path = public as $$
  delete from comments where entry_id = any(ids) and exists (select 1 from entries e where e.id = entry_id and e.deleted);
  delete from reactions where entry_id = any(ids) and exists (select 1 from entries e where e.id = entry_id and e.deleted);
$$;
revoke execute on function public.forget_entry_talk(text[]) from public, anon, authenticated;

create or replace function public.erase_deleted(k text, i text) returns void
language plpgsql security definer set search_path = public as $$
declare t trash; entry_ids text[];
begin
  select * into t from trash where kind = k and id = i;
  if not found then return; end if;
  if (k = 'journal' and journal_role(i) is distinct from 'owner')
     or (k <> 'journal' and coalesce(journal_role(t.journal_id), '') not in ('owner', 'editor')) then
    raise exception 'You can''t change that journal.';
  end if;
  entry_ids := case k when 'journal' then array(select id from trash where kind = 'entry' and journal_id = i and deleted_at >= t.deleted_at - interval '1 hour')
                      when 'entry' then array[i] else array[]::text[] end;
  update trash set data = '{}', deleted_at = now() - (keep_interval() + interval '1 day')
   where kind = 'media' and (entry_id = any(entry_ids) or (k = 'media' and id = i));
  delete from trash where (kind = 'entry' and id = any(entry_ids)) or (k = 'journal' and kind = 'journal' and id = i);
  perform forget_entry_talk(entry_ids);
  if k = 'journal' then delete from removed_shares where journal_id = i; end if;
  perform log_activity('delete_now', null, t.journal_id, case k when 'journal' then 'Journal' when 'entry' then 'Entry' else 'Photo, video or recording' end);
end $$;
revoke execute on function public.erase_deleted(text, text) from public, anon;
grant execute on function public.erase_deleted(text, text) to authenticated;

create or replace function public.empty_old_trash() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  perform forget_entry_talk(array(select id from trash where kind = 'entry' and deleted_at <= now() - keep_interval()));
  delete from trash where deleted_at <= now() - keep_interval();
  get diagnostics n = row_count;
  delete from removed_shares where removed_at <= now() - keep_interval();
  delete from activity_log where at <= now() - interval '1 year';
  if n > 0 then perform log_activity('purge', null, null, format('%s things in Recently deleted gone for good after %s days', n, keep_days())); end if;
  return n;
end $$;
revoke execute on function public.empty_old_trash() from public, anon, authenticated;

-- A restore from a nightly backup brings back the same parts: sharing for
-- journals, and comments and reactions on the entries it puts back.
create or replace function public.stage_backup(night date, include_changed boolean) returns text
language plpgsql security definer set search_path = public as $$
declare nj int; ne int; nm int; nc int; nr int;
begin
  insert into journals (id, owner_id, owner_email, data, updated_at, deleted)
    select row ->> 'id', (row ->> 'owner_id')::uuid, row ->> 'owner_email', '{}', (row ->> 'updated_at')::bigint, true
      from backup_stage where kind = 'journal'
         and exists (select 1 from auth.users u where u.id = (row ->> 'owner_id')::uuid)
    on conflict (id) do nothing;
  insert into entries (id, journal_id, author_id, data, updated_at, deleted)
    select row ->> 'id', row ->> 'journal_id', (row ->> 'author_id')::uuid, '{}', (row ->> 'updated_at')::bigint, true
      from backup_stage where kind = 'entry'
         and exists (select 1 from auth.users u where u.id = (row ->> 'author_id')::uuid)
    on conflict (id) do nothing;
  insert into media (id, entry_id, data, path, updated_at, deleted)
    select row ->> 'id', row ->> 'entry_id', '{}', row ->> 'path', (row ->> 'updated_at')::bigint, true
      from backup_stage where kind = 'media'
    on conflict (id) do nothing;

  insert into trash (kind, id, journal_id, entry_id, data, path, deleted_at, deleted_by, from_backup, extra)
    select 'journal', j.id, j.id, null, s.row -> 'data', null, now(), null, night,
           jsonb_build_object(
             'members', coalesce((select jsonb_agg(m.row) from backup_stage m where m.kind = 'member' and m.row ->> 'journal_id' = j.id), '[]'),
             'links', coalesce((select jsonb_agg(l.row) from backup_stage l join backup_stage e on e.kind = 'entry' and e.row ->> 'id' = l.row ->> 'entry_id'
                                 where l.kind = 'link' and e.row ->> 'journal_id' = j.id), '[]'))
      from backup_stage s join journals j on j.id = s.row ->> 'id'
     where s.kind = 'journal' and j.deleted and not (s.row ->> 'deleted')::boolean
    on conflict (kind, id) do nothing;
  get diagnostics nj = row_count;
  insert into trash (kind, id, journal_id, entry_id, data, path, deleted_at, deleted_by, from_backup)
    select 'entry', e.id, s.row ->> 'journal_id', null, s.row -> 'data', null, now(), null, night
      from backup_stage s join entries e on e.id = s.row ->> 'id'
     where s.kind = 'entry' and not (s.row ->> 'deleted')::boolean
       and (e.deleted or (include_changed and e.data is distinct from s.row -> 'data'))
    on conflict (kind, id) do nothing;
  get diagnostics ne = row_count;
  insert into trash (kind, id, journal_id, entry_id, data, path, deleted_at, deleted_by, from_backup)
    select 'media', m.id, e.journal_id, s.row ->> 'entry_id', s.row -> 'data', s.row ->> 'path', now(), null, night
      from backup_stage s join media m on m.id = s.row ->> 'id'
      left join entries e on e.id = s.row ->> 'entry_id'
     where s.kind = 'media' and m.deleted and not (s.row ->> 'deleted')::boolean
    on conflict (kind, id) do nothing;
  get diagnostics nm = row_count;

  -- Comments and reactions, only on entries that are deleted now (so nothing
  -- someone removed on purpose from a live entry comes back).
  insert into comments (id, entry_id, user_id, body, created_at, edited_at)
    select (row ->> 'id')::uuid, row ->> 'entry_id', (row ->> 'user_id')::uuid, row ->> 'body',
           (row ->> 'created_at')::timestamptz, (row ->> 'edited_at')::timestamptz
      from backup_stage s
     where s.kind = 'comment'
       and exists (select 1 from entries e where e.id = s.row ->> 'entry_id' and e.deleted)
       and exists (select 1 from auth.users u where u.id = (s.row ->> 'user_id')::uuid)
    on conflict (id) do nothing;
  get diagnostics nc = row_count;
  insert into reactions (entry_id, user_id, emoji, created_at)
    select row ->> 'entry_id', (row ->> 'user_id')::uuid, row ->> 'emoji', (row ->> 'created_at')::timestamptz
      from backup_stage s
     where s.kind = 'reaction'
       and exists (select 1 from entries e where e.id = s.row ->> 'entry_id' and e.deleted)
       and exists (select 1 from auth.users u where u.id = (s.row ->> 'user_id')::uuid)
    on conflict do nothing;
  get diagnostics nr = row_count;
  delete from backup_stage;
  perform log_activity('from_backup', null, null, format('Backup of %s: %s journals, %s entries, %s photos, videos or recordings, %s comments and %s reactions put in Recently deleted', night, nj, ne, nm, nc, nr));
  return format('%s journals, %s entries, %s photos, videos or recordings, %s comments and %s reactions put in Recently deleted', nj, ne, nm, nc, nr);
end $$;
revoke execute on function public.stage_backup(date, boolean) from public, anon, authenticated;

-- Names for everyone who wrote, commented or reacted in your journals, even
-- after they're no longer shared with them.
drop function if exists public.list_people();
create or replace function public.list_people()
returns table (user_id uuid, email text, name text, icon text, inactive boolean)
language sql stable security definer set search_path = public, auth as $$
  with mine as (
    select id, owner_id from journals where not deleted and journal_role(id) is not null
  ), ids as (
    select auth.uid() as uid
    union select owner_id from mine
    union select u.id from journal_members m join mine on mine.id = m.journal_id
                         join auth.users u on lower(u.email) = lower(m.email)
    union select unnest(e.contributors) from entries e join mine on mine.id = e.journal_id
    union select c.user_id from comments c join entries e on e.id = c.entry_id join mine on mine.id = e.journal_id
    union select r.user_id from reactions r join entries e on e.id = r.entry_id join mine on mine.id = e.journal_id
  )
  select u.id, u.email::text, p.name, p.icon, exists (select 1 from inactive_people x where x.user_id = u.id)
  from ids join auth.users u on u.id = ids.uid
  left join profiles p on p.user_id = u.id
  where auth.uid() is not null
$$;
grant execute on function public.list_people() to authenticated;

-- ─── Version 6: inactive people ──────────────────────────────────────────
-- An admin makes someone inactive instead of deleting them. They can't sign
-- in, they come off the shared journals they were in, and their own journals
-- that nobody else wrote in go to Recently deleted (gone for good after the
-- "Keep deleted things for" days). Everything they wrote or said in other
-- people's journals stays, shown greyed out. Reactivate undoes it all while
-- their journals are still waiting.

-- Which inactivation put a journal in Recently deleted (Reactivate brings it back).
alter table public.trash add column if not exists inactivation uuid;

-- Delete a journal the way the app does: stop sharing it, then hide its
-- photos, entries and the journal itself (their copies go to the trash).
create or replace function public.trash_journal(j text, who uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from journal_members where journal_id = j;
  delete from entry_shares where entry_id in (select id from entries where journal_id = j);
  update media set deleted = true, data = '{}', updated_at = now_ms()
   where not deleted and entry_id in (select id from entries where journal_id = j);
  update entries set deleted = true, data = '{}', updated_at = now_ms() where journal_id = j and not deleted;
  update journals set deleted = true, data = '{}', updated_at = now_ms() where id = j and not deleted;
  update trash set inactivation = who
   where (kind = 'journal' and id = j) or (kind in ('entry', 'media') and journal_id = j and deleted_at > now() - interval '1 minute');
end $$;
revoke execute on function public.trash_journal(text, uuid) from public, anon, authenticated;

-- Did anyone besides its owner write, add to or comment in this journal?
create or replace function public.others_wrote_in(j text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from entries e join journals o on o.id = e.journal_id
                  where e.journal_id = j and not e.deleted
                    and (e.author_id <> o.owner_id or exists (select 1 from unnest(e.contributors) c where c <> o.owner_id)))
      or exists (select 1 from comments c join entries e on e.id = c.entry_id join journals o on o.id = e.journal_id
                  where e.journal_id = j and not e.deleted and c.user_id <> o.owner_id)
$$;
revoke execute on function public.others_wrote_in(text) from public, anon, authenticated;

-- Inactivate: all of it happens, or none of it does.
create or replace function public.admin_inactivate(uid uuid) returns text
language plpgsql security definer set search_path = public, auth as $$
declare em text; mems jsonb; j record; gone int := 0; kept int := 0;
begin
  perform require_admin();
  if uid = auth.uid() then raise exception 'You can''t make yourself inactive.'; end if;
  if exists (select 1 from app_admins where user_id = uid) then raise exception 'Remove their admin rights first.'; end if;
  if exists (select 1 from inactive_people where user_id = uid) then raise exception 'They are already inactive.'; end if;
  select lower(email) into em from auth.users where id = uid;
  if em is null then raise exception 'That person is gone.'; end if;

  -- Off every shared journal (remembered, to put back on Reactivate).
  select coalesce(jsonb_agg(to_jsonb(m)), '[]') into mems from journal_members m where lower(m.email) = em;
  delete from journal_members where lower(email) = em;
  insert into inactive_people (user_id, memberships) values (uid, mems);

  -- Their own journals: to Recently deleted unless someone else wrote in them.
  for j in select id from journals where owner_id = uid and not deleted loop
    if others_wrote_in(j.id) then kept := kept + 1;
    else perform trash_journal(j.id, uid); gone := gone + 1; end if;
  end loop;

  -- Can't sign in, and signed out everywhere.
  update auth.users set banned_until = timestamptz '2999-01-01' where id = uid;
  delete from auth.sessions where user_id = uid;

  perform log_activity('inactivate', uid, null,
    format('Taken off %s shared journals; %s of their journals to Recently deleted; %s kept because others wrote in them',
           jsonb_array_length(mems), gone, kept));
  return format('%s|%s|%s', jsonb_array_length(mems), gone, kept);
end $$;
revoke execute on function public.admin_inactivate(uuid) from public, anon;
grant execute on function public.admin_inactivate(uuid) to authenticated;

-- Reactivate: can sign in again, back on their shared journals (those that
-- still exist), and their journals come back if they are still waiting.
-- Also lets back in someone blocked before Version 6.
create or replace function public.admin_reactivate(uid uuid) returns text
language plpgsql security definer set search_path = public, auth as $$
declare x inactive_people; em text; back_on int := 0; back int := 0; t record;
begin
  perform require_admin();
  select lower(email) into em from auth.users where id = uid;
  if em is null then raise exception 'That person is gone.'; end if;
  update auth.users set banned_until = null where id = uid;
  select * into x from inactive_people where user_id = uid;
  if found then
    delete from inactive_people where user_id = uid;
    insert into journal_members (journal_id, email, role, added_at, opened_at)
      select m ->> 'journal_id', em, coalesce(m ->> 'role', 'viewer'),
             coalesce((m ->> 'added_at')::timestamptz, now()), (m ->> 'opened_at')::timestamptz
        from jsonb_array_elements(x.memberships) m
       where exists (select 1 from journals jj where jj.id = m ->> 'journal_id' and not jj.deleted and jj.owner_id <> uid)
      on conflict (journal_id, email) do nothing;
    get diagnostics back_on = row_count;
    for t in select id from trash where kind = 'journal' and inactivation = uid and deleted_at > now() - keep_interval() loop
      perform restore_journal(t.id); back := back + 1;
    end loop;
  end if;
  perform log_activity('reactivate', uid, null,
    format('Back on %s shared journals; %s of their journals brought back', back_on, back));
  return format('%s|%s', back_on, back);
end $$;
revoke execute on function public.admin_reactivate(uuid) from public, anon;
grant execute on function public.admin_reactivate(uuid) to authenticated;

-- Shared journals kept because others wrote in them, whose owner is inactive.
create or replace function public.admin_kept_journals()
returns table (journal_id text, journal_name text, journal_color text, owner_id uuid,
               entries bigint, inactivated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select j.id, j.data ->> 'name', j.data ->> 'color', j.owner_id,
         (select count(*) from entries e where e.journal_id = j.id and not e.deleted), x.inactivated_at
    from journals j join inactive_people x on x.user_id = j.owner_id
   where is_admin() and not j.deleted
   order by x.inactivated_at, lower(j.data ->> 'name')
$$;
grant execute on function public.admin_kept_journals() to authenticated;

-- Delete one of those journals. It waits in the trash like any other, and
-- comes back if its owner is reactivated in time.
create or replace function public.admin_delete_journal(j text) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  perform require_admin();
  select owner_id into o from journals where id = j and not deleted;
  if o is null then raise exception 'That journal is already gone.'; end if;
  if not exists (select 1 from inactive_people where user_id = o) then
    raise exception 'Only journals of inactive people can be deleted here.';
  end if;
  perform trash_journal(j, o);
  perform log_activity('delete_journal', o, j, 'Kept journal deleted by an admin');
end $$;
revoke execute on function public.admin_delete_journal(text) from public, anon;
grant execute on function public.admin_delete_journal(text) to authenticated;

-- Give one of those journals to someone else: they become its owner. The
-- inactive owner can edit it again if they are reactivated.
create or replace function public.admin_give_journal(j text, to_user uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
declare o uuid; em text; old_em text;
begin
  perform require_admin();
  select owner_id into o from journals where id = j and not deleted;
  if o is null then raise exception 'That journal is already gone.'; end if;
  if not exists (select 1 from inactive_people where user_id = o) then
    raise exception 'Only journals of inactive people can be given away here.';
  end if;
  if exists (select 1 from inactive_people where user_id = to_user) then raise exception 'They are inactive too.'; end if;
  select lower(email) into em from auth.users where id = to_user;
  if em is null then raise exception 'That person is gone.'; end if;
  select lower(email) into old_em from auth.users where id = o;
  update journals set owner_id = to_user, owner_email = em, updated_at = now_ms() where id = j;
  delete from journal_members where journal_id = j and lower(email) = em;
  update inactive_people
     set memberships = memberships || jsonb_build_array(jsonb_build_object('journal_id', j, 'email', old_em, 'role', 'editor', 'added_at', now()))
   where user_id = o;
  perform log_activity('give_journal', o, j, 'Given to ' || em);
end $$;
revoke execute on function public.admin_give_journal(text, uuid) from public, anon;
grant execute on function public.admin_give_journal(text, uuid) to authenticated;

-- Deleting someone in the Supabase dashboard would wipe everything they ever
-- wrote, in every journal. Stop it: make them inactive in the app instead.
-- (To really delete someone, run `set app.allow_delete_person = 'yes';` first
-- in the same SQL Editor query.)
create or replace function public.no_deleting_people() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('app.allow_delete_person', true), '') <> 'yes' then
    raise exception 'Don''t delete people here: it would erase everything they wrote. Use Inactivate on the app''s Admin page.';
  end if;
  return old;
end $$;
drop trigger if exists no_deleting_people on auth.users;
create trigger no_deleting_people before delete on auth.users for each row execute function public.no_deleting_people();

-- What would go the next night if the wait were d days: things in Recently
-- deleted, and journals of inactive people among them.
create or replace function public.admin_keep_preview(d integer)
returns table (items bigint, journals bigint, inactive_journals bigint)
language sql stable security definer set search_path = public as $$
  select count(*), count(*) filter (where kind = 'journal'),
         count(*) filter (where kind = 'journal' and inactivation is not null)
    from trash
   where is_admin() and kind in ('journal', 'entry')
     and deleted_at <= now() - make_interval(days => d)
$$;
grant execute on function public.admin_keep_preview(integer) to authenticated;

-- The Activity log for the Admin page (the last year, newest first).
create or replace function public.admin_activity()
returns table (at timestamptz, actor uuid, action text, person uuid, journal_id text, journal_name text, detail text, ok boolean)
language sql stable security definer set search_path = public as $$
  select l.at, l.actor, l.action, l.person, l.journal_id, coalesce(j.data ->> 'name', t.data ->> 'name'), l.detail, l.ok
    from activity_log l
    left join journals j on j.id = l.journal_id
    left join trash t on t.kind = 'journal' and t.id = l.journal_id
   where is_admin() and l.at > now() - interval '1 year'
   order by l.at desc
   limit 1000
$$;
grant execute on function public.admin_activity() to authenticated;

