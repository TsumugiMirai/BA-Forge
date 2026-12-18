-- BA Forge online library database (PostgreSQL 14+). Run by install.sh as
-- the postgres superuser; running it again keeps all data.
--
-- Roles (cluster-wide names, so they are prefixed):
--   ba_recard_owner          owns the tables and functions (no login)
--   ba_recard_authenticator  PostgREST logs in with it and switches per request to
--   ba_recard_anon           requests without a token: may only call api.login
--                            and api.register
--   ba_recard_editor         requests with a token from api.login/api.register;
--                            who it is (the token's "sub") is private.accounts.username
--
-- Accounts (since 2026-11-30): anyone may register, no invite code. Roles are
-- superadmin (the account "admin": manages accounts, sees and may delete
-- everything), admin (may create teams and manages the ones it created) and
-- member. Cards and specializations belong to the account that made them and
-- optionally to a team: row-level security shows each account only its own
-- and its teams' rows (the super administrator sees all).
--
-- psql variables set by install.sh: auth_password, jwt_secret

\set ON_ERROR_STOP on

do $$
begin
  if not exists (select from pg_roles where rolname = 'ba_recard_owner') then
    create role ba_recard_owner nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'ba_recard_authenticator') then
    create role ba_recard_authenticator login noinherit;
  end if;
  if not exists (select from pg_roles where rolname = 'ba_recard_anon') then
    create role ba_recard_anon nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'ba_recard_editor') then
    create role ba_recard_editor nologin;
  end if;
end $$;

alter role ba_recard_authenticator with login noinherit password :'auth_password';
grant ba_recard_anon, ba_recard_editor to ba_recard_authenticator;

select 'create database ba_recard owner ba_recard_owner'
where not exists (select from pg_database where datname = 'ba_recard') \gexec

\connect ba_recard

revoke all on database ba_recard from public;
grant connect on database ba_recard to ba_recard_authenticator;
revoke all on schema public from public;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
grant usage on schema extensions to ba_recard_owner;

-- api: what PostgREST serves (db-schemas); private: never served
create schema if not exists api authorization ba_recard_owner;
create schema if not exists private authorization ba_recard_owner;

set role ba_recard_owner;

-- Online card library (same columns as the former Supabase table)
create table if not exists api.cards (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  -- display name of the account that created the card (set by a trigger;
  -- cards from before accounts existed keep the nickname typed back then)
  author text not null default '',
  unit_id integer,
  -- the card in BA Forge's exported-file JSON format
  data jsonb not null,
  -- bumped on every update; the app saves only if it still matches, so two
  -- people editing the same card cannot silently overwrite each other
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Custom specializations (the first six rows, ids 1-6, are the China Mod's)
create table if not exists api.specs (
  id smallint primary key,
  name text not null,
  -- image data URL (WebP/PNG); null = default badge
  icon text,
  description text not null default '',
  -- [{ "source": "card", "id": "<cards.id>" } | { "source": "unit", "id": <game unit id> }]
  units jsonb not null default '[]'::jsonb,
  version integer not null default 1,
  updated_at timestamptz not null default now()
);
-- points per arsenal category, keyed by UnitCategoryType id ("0" recon …
-- "6" aircraft), like the game's Specializations.ReconPoints etc.; {} = unset
-- (added 2026-11-27)
alter table api.specs add column if not exists points jsonb not null default '{}'::jsonb;

-- Custom specializations of any nation (2026-11-27, second change): ids come
-- from a sequence (the six China rows keep 1-6). faction is the nation or
-- side it belongs to, sort its place in the list, created_by who added it.
do $$
begin
  if not exists (select from information_schema.columns
                 where table_schema = 'api' and table_name = 'specs' and column_name = 'faction') then
    alter table api.specs add column faction text not null default '';
    -- the six existing rows are the China Mod's specializations
    update api.specs set faction = '中国';
  end if;
end $$;
alter table api.specs add column if not exists sort integer not null default 0;
alter table api.specs add column if not exists created_by text;
create sequence if not exists api.specs_id_seq as smallint owned by api.specs.id;
select setval('api.specs_id_seq', greatest((select max(id) from api.specs), 6));
alter table api.specs alter column id set default nextval('api.specs_id_seq');

create or replace function private.touch_row() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  new.version := old.version + 1;
  return new;
end $$;

drop trigger if exists cards_touch on api.cards;
create trigger cards_touch before update on api.cards
  for each row execute function private.touch_row();
drop trigger if exists specs_touch on api.specs;
create trigger specs_touch before update on api.specs
  for each row execute function private.touch_row();

-- Accounts. Passwords are bcrypt hashes: people register on the page
-- (api.register), or the server tool ba-recard-set-password sets one.
create table if not exists private.accounts (
  username text primary key,
  password_hash text not null,
  updated_at timestamptz not null default now()
);
-- added with registration (2026-11-26)
alter table private.accounts add column if not exists display_name text not null default '';
alter table private.accounts add column if not exists role text not null default 'member';
alter table private.accounts add column if not exists created_at timestamptz not null default now();
-- logins (tokens) carry this number; changing or resetting the password
-- raises it, which signs the account out everywhere else (2026-11-30)
alter table private.accounts drop column if exists tokens_after;
alter table private.accounts add column if not exists token_version integer not null default 0;
alter table private.accounts drop constraint if exists accounts_role_check;
alter table private.accounts add constraint accounts_role_check
  check (role in ('superadmin', 'admin', 'member'));
-- account names are unique ignoring case
create unique index if not exists accounts_username_ci on private.accounts (lower(username));
-- the original account "admin" is the super administrator (only while there
-- is none; the role is not handed out from the page)
update private.accounts set role = 'superadmin'
  where username = 'admin' and not exists (select from private.accounts where role = 'superadmin');

-- Invite codes were dropped on 2026-11-30 (anyone may register now)
drop function if exists api.admin_set_invite_code(text);
drop table if exists private.invite_codes;

-- Teams (2026-11-30): made by an admin, who manages its members; the
-- cards and specializations put into a team are shared by its members.
create table if not exists private.teams (
  id serial primary key,
  name text not null,
  -- the admin who made it (it manages the team, with the super administrator)
  created_by text,
  created_at timestamptz not null default now()
);
create table if not exists private.team_members (
  team_id integer not null references private.teams (id) on delete cascade,
  username text not null references private.accounts (username) on update cascade on delete cascade,
  added_at timestamptz not null default now(),
  primary key (team_id, username)
);
create index if not exists team_members_username on private.team_members (username);

-- Where a card or specialization lives: its creator's own space (team_id
-- null) or a team.
alter table api.cards add column if not exists team_id integer references private.teams (id) on delete set null;
alter table api.specs add column if not exists team_id integer references private.teams (id) on delete set null;
create index if not exists cards_team on api.cards (team_id);
create index if not exists specs_team on api.specs (team_id);
-- (on 2026-11-30, until the page with teams went live, rows added without a
-- team_id went into the shared team; the page now always says where)
alter table api.cards alter column team_id drop default;
alter table api.specs alter column team_id drop default;
drop function if exists private.default_team();

-- Who made / last saved a card or specialization, stamped from the login
-- token by triggers (author/editor are display names, *_by are usernames).
alter table api.cards add column if not exists editor text not null default '';
alter table api.cards add column if not exists created_by text;
alter table api.cards add column if not exists updated_by text;
alter table api.specs add column if not exists editor text not null default '';
alter table api.specs add column if not exists updated_by text;
create index if not exists cards_created_by on api.cards (created_by);

-- the username of the request's login token (null outside PostgREST)
create or replace function private.request_user() returns text
language sql stable set search_path = '' as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), ''), '{}')::json ->> 'sub'
$$;

-- functions below that change rows on behalf of an administrator (moving or
-- handing over cards) set this for their transaction, so the stamping
-- triggers let the owner change
create or replace function private.maintenance() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(current_setting('ba_recard.maintenance', true), '') = 'on'
$$;

create or replace function private.display_name(account text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select coalesce(nullif(a.display_name, ''), a.username) from private.accounts a where a.username = account),
    account)
$$;

create or replace function private.is_admin(account text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select from private.accounts a where a.username = account and a.role in ('admin', 'superadmin'))
$$;

create or replace function private.is_super(account text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select from private.accounts a where a.username = account and a.role = 'superadmin')
$$;

create or replace function private.in_team(account text, team integer) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select from private.team_members m where m.team_id = team and m.username = account)
$$;

-- the super administrator manages every team; an admin the ones it made
create or replace function private.manages_team(account text, team integer) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_super(account) or exists (
    select from private.teams t join private.accounts a on a.username = t.created_by
    where t.id = team and t.created_by = account and a.role in ('admin', 'superadmin'))
$$;

-- Row-level security of cards and specializations: the request's account
-- sees (and may edit) the rows it made, the rows of its teams, and as super
-- administrator every row.
create or replace function private.can_see(owner text, team integer) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  who text := private.request_user();
begin
  if who is null then
    return false;
  end if;
  return (owner is not null and owner = who) or private.is_super(who)
    or (team is not null and private.in_team(who, team));
end $$;

-- whether the request's account may put a row into this team (null = its
-- own space)
create or replace function private.can_place(team integer) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  who text := private.request_user();
begin
  if who is null then
    return false;
  end if;
  return team is null or private.is_super(who) or private.in_team(who, team);
end $$;

-- whether the request's account may delete a row or move it to another
-- space: its maker, the manager of its team, the super administrator
create or replace function private.may_manage(owner text, team integer) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  who text := private.request_user();
begin
  if who is null then
    return false;
  end if;
  return (owner is not null and owner = who) or private.is_super(who)
    or (team is not null and private.manages_team(who, team));
end $$;

create or replace function private.stamp_card() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  who text := private.request_user();
  nick text;
begin
  if who is null or private.maintenance() then
    return new;
  end if;
  nick := private.display_name(who);
  new.editor := nick;
  new.updated_by := who;
  if tg_op = 'INSERT' then
    new.author := nick;
    new.created_by := who;
  else
    new.author := old.author;
    new.created_by := old.created_by;
    if new.team_id is distinct from old.team_id and not private.may_manage(old.created_by, old.team_id) then
      raise sqlstate 'PT403' using message = 'not_owner';
    end if;
  end if;
  return new;
end $$;

create or replace function private.stamp_spec() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  who text := private.request_user();
begin
  if private.maintenance() then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    new.created_by := old.created_by;
    if who is not null and new.team_id is distinct from old.team_id
       and not private.may_manage(old.created_by, old.team_id) then
      raise sqlstate 'PT403' using message = 'not_owner';
    end if;
  end if;
  if who is not null then
    new.editor := private.display_name(who);
    new.updated_by := who;
    if tg_op = 'INSERT' then
      new.created_by := who;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists cards_stamp on api.cards;
create trigger cards_stamp before insert or update on api.cards
  for each row execute function private.stamp_card();
drop trigger if exists specs_stamp on api.specs;
create trigger specs_stamp before insert or update on api.specs
  for each row execute function private.stamp_spec();

-- Only the maker, the manager of the row's team or the super administrator
-- may delete a card or specialization (rows from before accounts existed
-- have no maker)
create or replace function private.guard_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.request_user() is not null and not private.maintenance()
     and not private.may_manage(old.created_by, old.team_id) then
    raise sqlstate 'PT403' using message = 'not_owner';
  end if;
  return old;
end $$;

drop trigger if exists cards_guard_delete on api.cards;
create trigger cards_guard_delete before delete on api.cards
  for each row execute function private.guard_delete();
drop trigger if exists specs_guard_delete on api.specs;
create trigger specs_guard_delete before delete on api.specs
  for each row execute function private.guard_delete();
drop function if exists private.guard_card_delete();

alter table api.cards enable row level security;
alter table api.specs enable row level security;

drop policy if exists cards_read on api.cards;
create policy cards_read on api.cards for select to ba_recard_editor
  using (private.can_see(created_by, team_id));
drop policy if exists cards_add on api.cards;
create policy cards_add on api.cards for insert to ba_recard_editor
  with check (private.can_place(team_id));
drop policy if exists cards_change on api.cards;
create policy cards_change on api.cards for update to ba_recard_editor
  using (private.can_see(created_by, team_id)) with check (private.can_see(created_by, team_id));
drop policy if exists cards_remove on api.cards;
create policy cards_remove on api.cards for delete to ba_recard_editor
  using (private.can_see(created_by, team_id));

drop policy if exists specs_read on api.specs;
create policy specs_read on api.specs for select to ba_recard_editor
  using (private.can_see(created_by, team_id));
drop policy if exists specs_add on api.specs;
create policy specs_add on api.specs for insert to ba_recard_editor
  with check (private.can_place(team_id));
drop policy if exists specs_change on api.specs;
create policy specs_change on api.specs for update to ba_recard_editor
  using (private.can_see(created_by, team_id)) with check (private.can_see(created_by, team_id));
drop policy if exists specs_remove on api.specs;
create policy specs_remove on api.specs for delete to ba_recard_editor
  using (private.can_see(created_by, team_id));

-- Tier lists (夯拉榜, 2026-12-17): boards of units ranked in five tiers, 夯
-- at the top to 拉 at the bottom. Administrators (and the super
-- administrator) see and change them, nobody else (the page #tier).
create table if not exists api.tier_boards (
  id serial primary key,
  -- the arsenal category it is shown in (侦察, 步兵, 载具, 支援, 直升机,
  -- 飞机) and its place there
  category text not null default '',
  name text not null,
  sort integer not null default 0,
  -- one list per tier, top first; each entry
  -- {"id", "unitId", "selection": {"<modification id>": <option id>}, "note"}
  tiers jsonb not null default '[[],[],[],[],[]]'::jsonb check (jsonb_typeof(tiers) = 'array'),
  -- units set aside for the board, not ranked yet (待选区), entries as above
  pending jsonb not null default '[]'::jsonb check (jsonb_typeof(pending) = 'array'),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table api.tier_boards add column if not exists pending jsonb not null default '[]'::jsonb
  check (jsonb_typeof(pending) = 'array');
-- (2026-12-18) the categories are the arsenal's: the draft's 战车 is 载具
update api.tier_boards set category = '载具' where category = '战车';

drop trigger if exists tier_boards_touch on api.tier_boards;
create trigger tier_boards_touch before update on api.tier_boards
  for each row execute function private.touch_row();

-- whether the request comes from an administrator or the super administrator
create or replace function private.request_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_admin(private.request_user())
$$;

create or replace function private.stamp_tier_board() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_by := coalesce(private.request_user(), new.updated_by);
  return new;
end $$;

drop trigger if exists tier_boards_stamp on api.tier_boards;
create trigger tier_boards_stamp before insert or update on api.tier_boards
  for each row execute function private.stamp_tier_board();

alter table api.tier_boards enable row level security;
-- (until 2026-12-18 only the super administrator: policy tier_boards_super)
drop policy if exists tier_boards_super on api.tier_boards;
drop function if exists private.request_is_super();
drop policy if exists tier_boards_admin on api.tier_boards;
create policy tier_boards_admin on api.tier_boards for all to ba_recard_editor
  using (private.request_is_admin()) with check (private.request_is_admin());

-- POST /rpc/save_tier_boards {"boards": [{"id", "version", "category", "name",
--   "sort", "tiers", "pending"}, …]} -> the saved rows (a field left out
--   keeps its value). All or nothing, so an entry moved from one board to
--   another is never lost or doubled: a board saved elsewhere in the
--   meantime (another version) -> 409 "conflict"; not an administrator -> 403
create or replace function api.save_tier_boards(boards jsonb) returns setof api.tier_boards
language plpgsql set search_path = '' as $$
declare
  b jsonb;
  saved api.tier_boards;
begin
  if not private.request_is_admin() then
    raise sqlstate 'PT403' using message = 'not_allowed';
  end if;
  for b in select value from jsonb_array_elements(boards) loop
    update api.tier_boards t set
        category = coalesce(b ->> 'category', t.category),
        name = coalesce(b ->> 'name', t.name),
        sort = coalesce((b ->> 'sort')::integer, t.sort),
        tiers = coalesce(b -> 'tiers', t.tiers),
        pending = coalesce(b -> 'pending', t.pending)
      where t.id = (b ->> 'id')::integer and t.version = (b ->> 'version')::integer
      returning t.* into saved;
    if not found then
      raise sqlstate 'PT409' using message = 'conflict';
    end if;
    return next saved;
  end loop;
end $$;

-- jwt_secret: the HS256 key api.login signs tokens with; PostgREST checks
-- them with the same key (jwt-secret in /etc/ba-recard/postgrest.conf)
create table if not exists private.settings (
  key text primary key,
  value text not null
);
insert into private.settings (key, value) values ('jwt_secret', :'jwt_secret')
  on conflict (key) do update set value = excluded.value;

create or replace function private.base64url(data bytea) returns text
language sql immutable strict set search_path = '' as $$
  select rtrim(translate(encode(data, 'base64'), E'+/\n', '-_'), '=')
$$;

create or replace function private.jwt_sign(claims json) returns text
language plpgsql stable set search_path = '' as $$
declare
  secret text;
  signing_input text;
begin
  select s.value into strict secret from private.settings s where s.key = 'jwt_secret';
  signing_input := private.base64url(convert_to('{"alg":"HS256","typ":"JWT"}', 'utf8'))
    || '.' || private.base64url(convert_to(claims::text, 'utf8'));
  return signing_input || '.' || private.base64url(
    extensions.hmac(convert_to(signing_input, 'utf8'), convert_to(secret, 'utf8'), 'sha256'));
end $$;

create or replace function private.session(account text) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'token', private.jwt_sign(json_build_object(
      'role', 'ba_recard_editor', 'sub', a.username, 'tv', a.token_version,
      'exp', extract(epoch from now() + interval '30 days')::bigint)),
    'expires_at', extract(epoch from now() + interval '30 days')::bigint,
    'username', a.username,
    'display_name', a.display_name,
    'role', a.role)
  from private.accounts a where a.username = account
$$;

-- Run by PostgREST before every request (db-pre-request): a token of an
-- account that no longer exists, or one from before its password was last
-- changed (older token_version; tokens from before 2026-11-30 count as 0),
-- is turned down with 401, and the page shows the login again.
create or replace function private.check_request() returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  claims json;
  who text;
  current_version integer;
begin
  claims := nullif(nullif(current_setting('request.jwt.claims', true), ''), '{}')::json;
  who := claims ->> 'sub';
  if who is null then
    return;
  end if;
  select a.token_version into current_version from private.accounts a where a.username = who;
  if not found then
    raise sqlstate 'PT401' using message = 'account';
  end if;
  if coalesce(nullif(claims ->> 'tv', '')::integer, 0) <> current_version then
    raise sqlstate 'PT401' using message = 'expired';
  end if;
end $$;

-- POST /rpc/login {"username": "...", "password": "..."}
--   -> {"token": "<JWT for ba_recard_editor>", "expires_at": <unix seconds>,
--       "username", "display_name", "role"}
--   wrong account or password -> HTTP 403 (SQLSTATE 28P01)
-- Account names match case-insensitively.
create or replace function api.login(username text, password text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  account text := btrim(coalesce(login.username, ''));
  found_name text;
  stored text;
begin
  select a.username, a.password_hash into found_name, stored
    from private.accounts a where lower(a.username) = lower(account)
    order by a.username = account desc limit 1;
  if stored is null then
    -- same work as a real check, so an unknown account answers as slowly
    perform extensions.crypt(coalesce(login.password, ''), extensions.gen_salt('bf', 10));
    raise exception 'wrong account or password' using errcode = '28P01';
  end if;
  if extensions.crypt(coalesce(login.password, ''), stored) <> stored then
    raise exception 'wrong account or password' using errcode = '28P01';
  end if;
  return private.session(found_name);
end $$;

-- POST /rpc/register {"username", "password", "display_name"}
--   -> same answer as api.login (signed in right away)
--   bad account name -> 400 "username"; password under 6 chars -> 400 "password";
--   name taken -> 409 "taken"
-- invite_code is ignored: it only lets pages from before 2026-11-30 still
-- call this.
drop function if exists api.register(text, text, text, text);
create function api.register(username text, password text, display_name text default '', invite_code text default null)
returns json
language plpgsql security definer set search_path = '' as $$
declare
  account text := btrim(coalesce(register.username, ''));
  nick text := left(btrim(coalesce(register.display_name, '')), 32);
begin
  if account !~ '^[^[:space:][:cntrl:]/\\]{2,24}$' then
    raise sqlstate 'PT400' using message = 'username';
  end if;
  if length(coalesce(register.password, '')) < 6 then
    raise sqlstate 'PT400' using message = 'password';
  end if;
  if exists (select from private.accounts a where lower(a.username) = lower(account)) then
    raise sqlstate 'PT409' using message = 'taken';
  end if;
  insert into private.accounts (username, password_hash, display_name)
    values (account, extensions.crypt(register.password, extensions.gen_salt('bf', 10)), nick);
  return private.session(account);
end $$;

-- POST /rpc/me -> {"username", "display_name", "role"} of the login token
create or replace function api.me() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('username', a.username, 'display_name', a.display_name, 'role', a.role)
  from private.accounts a where a.username = private.request_user()
$$;

-- POST /rpc/set_display_name {"display_name"} -> same as api.me
create or replace function api.set_display_name(display_name text) returns json
language plpgsql security definer set search_path = '' as $$
begin
  update private.accounts a
    set display_name = left(btrim(coalesce(set_display_name.display_name, '')), 32), updated_at = now()
    where a.username = private.request_user();
  return api.me();
end $$;

-- POST /rpc/change_password {"old_password", "new_password"}
--   -> a new login (same answer as api.login): other browsers are signed out
--   wrong old password -> 403; new one under 6 chars -> 400 "password"
drop function if exists api.change_password(text, text);
create function api.change_password(old_password text, new_password text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  who text := private.request_user();
  stored text;
begin
  select a.password_hash into stored from private.accounts a where a.username = who;
  if stored is null or extensions.crypt(coalesce(change_password.old_password, ''), stored) <> stored then
    raise exception 'wrong password' using errcode = '28P01';
  end if;
  if length(coalesce(change_password.new_password, '')) < 6 then
    raise sqlstate 'PT400' using message = 'password';
  end if;
  update private.accounts a
    set password_hash = extensions.crypt(change_password.new_password, extensions.gen_salt('bf', 10)),
        updated_at = now(), token_version = a.token_version + 1
    where a.username = who;
  return private.session(who);
end $$;

-- the units entry of an online card in api.specs.units
create or replace function private.is_card_ref(entry jsonb, card text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(entry ->> 'source' = 'card' and lower(entry ->> 'id') = lower(card), false)
$$;

create or replace function private.drop_card_ref(units jsonb, card text) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(e.u order by e.ord), '[]'::jsonb)
  from jsonb_array_elements(units) with ordinality as e(u, ord)
  where not private.is_card_ref(e.u, card)
$$;

-- a deleted card leaves the specializations it was in
create or replace function private.unlink_card() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update api.specs s set units = private.drop_card_ref(s.units, old.id::text)
    where exists (select from jsonb_array_elements(s.units) as x(u) where private.is_card_ref(x.u, old.id::text));
  return old;
end $$;

drop trigger if exists cards_unlink on api.cards;
create trigger cards_unlink after delete on api.cards
  for each row execute function private.unlink_card();

-- POST /rpc/set_card_specs {"card_id": "<uuid>", "spec_ids": [1, 3]}
--   puts an online card into exactly these specializations ([] = none) of the
--   ones the account can see: it is appended to the ones it is new to and
--   keeps its place in the others.
--   -> [{"id", "version"}] of every specialization the account can see
--   unknown card -> 404 "card"
create or replace function api.set_card_specs(card_id uuid, spec_ids integer[]) returns json
language plpgsql security definer set search_path = '' as $$
declare
  wanted integer[] := coalesce(set_card_specs.spec_ids, '{}');
  card text := set_card_specs.card_id::text;
begin
  if not exists (select from api.cards c
                 where c.id = set_card_specs.card_id and private.can_see(c.created_by, c.team_id)) then
    raise sqlstate 'PT404' using message = 'card';
  end if;
  update api.specs s set units = private.drop_card_ref(s.units, card)
    where s.id <> all(wanted) and private.can_see(s.created_by, s.team_id)
      and exists (select from jsonb_array_elements(s.units) as x(u) where private.is_card_ref(x.u, card));
  update api.specs s set units = s.units || jsonb_build_array(jsonb_build_object('source', 'card', 'id', card))
    where s.id = any(wanted) and private.can_see(s.created_by, s.team_id)
      and not exists (select from jsonb_array_elements(s.units) as x(u) where private.is_card_ref(x.u, card));
  return (select coalesce(json_agg(json_build_object('id', s.id, 'version', s.version) order by s.id), '[]'::json)
          from api.specs s where private.can_see(s.created_by, s.team_id));
end $$;

-- POST /rpc/move_spec {"spec_id", "team_id", "with_cards"}
--   puts a specialization into a team (null = its maker's own space); with
--   with_cards, the cards it uses that the mover made and that were in the
--   same space go along. Its maker, the manager of its team or the super
--   administrator may move it, into a team the mover is in.
--   -> the specialization row
--   unknown -> 404 "spec"; not allowed -> 403 "not_owner" / "team"
create or replace function api.move_spec(spec_id integer, team_id integer, with_cards boolean default false)
returns json
language plpgsql security definer set search_path = '' as $$
declare
  me text := private.request_user();
  s api.specs;
begin
  select * into s from api.specs x where x.id = move_spec.spec_id;
  if not found or not private.can_see(s.created_by, s.team_id) then
    raise sqlstate 'PT404' using message = 'spec';
  end if;
  if not private.may_manage(s.created_by, s.team_id) then
    raise sqlstate 'PT403' using message = 'not_owner';
  end if;
  if not private.can_place(move_spec.team_id) then
    raise sqlstate 'PT403' using message = 'team';
  end if;
  update api.specs x set team_id = move_spec.team_id where x.id = s.id;
  if move_spec.with_cards then
    update api.cards c set team_id = move_spec.team_id
      where c.created_by = me and c.team_id is not distinct from s.team_id
        and c.team_id is distinct from move_spec.team_id
        and exists (select from jsonb_array_elements(s.units) as x(u) where private.is_card_ref(x.u, c.id::text));
  end if;
  return (select row_to_json(x) from api.specs x where x.id = s.id);
end $$;

-- POST /rpc/my_teams -> [{"id", "name", "created_by", "manages", "member",
--   "members": [{"username", "display_name"}]}]: the teams the account is in
--   (the super administrator: every team)
create or replace function api.my_teams() returns json
language sql stable security definer set search_path = '' as $$
  select coalesce(json_agg(json_build_object(
      'id', t.id,
      'name', t.name,
      'created_by', t.created_by,
      'manages', private.manages_team(private.request_user(), t.id),
      'member', private.in_team(private.request_user(), t.id),
      'members', (select coalesce(json_agg(json_build_object(
                      'username', a.username, 'display_name', a.display_name) order by m.added_at, a.username), '[]'::json)
                  from private.team_members m join private.accounts a on a.username = m.username
                  where m.team_id = t.id))
    order by t.id), '[]'::json)
  from private.teams t
  where private.in_team(private.request_user(), t.id) or private.is_super(private.request_user())
$$;

-- Account management. Each raises 403 "admin" for a member.
create or replace function private.require_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin(private.request_user()) then
    raise sqlstate 'PT403' using message = 'admin';
  end if;
end $$;

-- the super administrator only: 403 "super"
create or replace function private.require_super() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_super(private.request_user()) then
    raise sqlstate 'PT403' using message = 'super';
  end if;
end $$;

-- a team's manager only: 404 "team" / 403 "not_manager"
create or replace function private.require_manager(team integer) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select from private.teams t where t.id = team) then
    raise sqlstate 'PT404' using message = 'team';
  end if;
  if not private.manages_team(private.request_user(), team) then
    raise sqlstate 'PT403' using message = 'not_manager';
  end if;
end $$;

create or replace function private.overview() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  return json_build_object(
    'accounts', (select coalesce(json_agg(json_build_object(
        'username', a.username, 'display_name', a.display_name, 'role', a.role,
        'created_at', a.created_at,
        'cards', (select count(*) from api.cards c where c.created_by = a.username),
        'specs', (select count(*) from api.specs s where s.created_by = a.username),
        'teams', (select coalesce(json_agg(m.team_id order by m.team_id), '[]'::json)
                  from private.team_members m where m.username = a.username))
        order by a.created_at, a.username), '[]'::json)
      from private.accounts a),
    'teams', (select coalesce(json_agg(json_build_object(
        'id', t.id, 'name', t.name, 'created_by', t.created_by, 'created_at', t.created_at,
        'manages', private.manages_team(private.request_user(), t.id),
        'cards', (select count(*) from api.cards c where c.team_id = t.id),
        'specs', (select count(*) from api.specs s where s.team_id = t.id),
        'members', (select coalesce(json_agg(m.username order by m.added_at, m.username), '[]'::json)
                    from private.team_members m where m.team_id = t.id))
        order by t.id), '[]'::json)
      from private.teams t));
end $$;

-- POST /rpc/admin_overview -> {"accounts": [...], "teams": [...]}
--   admins and the super administrator
create or replace function api.admin_overview() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return private.overview();
end $$;

-- POST /rpc/admin_reset_password {"username", "new_password"} -> true
--   super administrator only; signs that account out everywhere
--   new password under 6 chars -> 400 "password"; unknown account -> 404 "account"
create or replace function api.admin_reset_password(username text, new_password text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_super();
  if length(coalesce(admin_reset_password.new_password, '')) < 6 then
    raise sqlstate 'PT400' using message = 'password';
  end if;
  update private.accounts a
    set password_hash = extensions.crypt(admin_reset_password.new_password, extensions.gen_salt('bf', 10)),
        updated_at = now(), token_version = a.token_version + 1
    where a.username = admin_reset_password.username;
  if not found then
    raise sqlstate 'PT404' using message = 'account';
  end if;
  return true;
end $$;

-- POST /rpc/admin_set_role {"username", "role": "admin" | "member"} -> admin_overview
--   super administrator only; its own role cannot be changed here -> 403 "super"
create or replace function api.admin_set_role(username text, role text) returns json
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_super();
  if admin_set_role.role not in ('admin', 'member') then
    raise sqlstate 'PT400' using message = 'role';
  end if;
  if private.is_super(admin_set_role.username) then
    raise sqlstate 'PT403' using message = 'super';
  end if;
  update private.accounts a set role = admin_set_role.role, updated_at = now()
    where a.username = admin_set_role.username;
  if not found then
    raise sqlstate 'PT404' using message = 'account';
  end if;
  return private.overview();
end $$;

-- POST /rpc/admin_delete_account {"username", "keep_data"} -> admin_overview
--   super administrator only (not itself). The account's cards and
--   specializations in teams pass to the super administrator; its own ones
--   too with keep_data, else they are deleted. Teams it made pass on as well.
create or replace function api.admin_delete_account(username text, keep_data boolean default true) returns json
language plpgsql security definer set search_path = '' as $$
declare
  me text := private.request_user();
  target text := admin_delete_account.username;
begin
  perform private.require_super();
  if not exists (select from private.accounts a where a.username = target) then
    raise sqlstate 'PT404' using message = 'account';
  end if;
  if target = me or private.is_super(target) then
    raise sqlstate 'PT403' using message = 'super';
  end if;
  perform set_config('ba_recard.maintenance', 'on', true);
  if not admin_delete_account.keep_data then
    delete from api.cards c where c.created_by = target and c.team_id is null;
    delete from api.specs s where s.created_by = target and s.team_id is null;
  end if;
  update api.cards c set created_by = me where c.created_by = target;
  update api.specs s set created_by = me where s.created_by = target;
  update private.teams t set created_by = me where t.created_by = target;
  delete from private.accounts a where a.username = target;
  perform set_config('ba_recard.maintenance', 'off', true);
  return private.overview();
end $$;

-- POST /rpc/create_team {"name"} -> admin_overview; admins (who then manage
--   it, and are its first member) and the super administrator
--   empty name -> 400 "name"
create or replace function api.create_team(name text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  me text := private.request_user();
  team_name text := left(btrim(coalesce(create_team.name, '')), 40);
  new_id integer;
begin
  perform private.require_admin();
  if team_name = '' then
    raise sqlstate 'PT400' using message = 'name';
  end if;
  insert into private.teams (name, created_by) values (team_name, me) returning id into new_id;
  insert into private.team_members (team_id, username) values (new_id, me);
  return private.overview();
end $$;

-- POST /rpc/rename_team {"team_id", "name"} -> admin_overview; its manager
create or replace function api.rename_team(team_id integer, name text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  team_name text := left(btrim(coalesce(rename_team.name, '')), 40);
begin
  perform private.require_manager(rename_team.team_id);
  if team_name = '' then
    raise sqlstate 'PT400' using message = 'name';
  end if;
  update private.teams t set name = team_name where t.id = rename_team.team_id;
  return private.overview();
end $$;

-- POST /rpc/delete_team {"team_id"} -> admin_overview; its manager. Its cards
--   and specializations go back to their makers' own space (those without a
--   maker to whoever deletes the team); nothing is deleted.
create or replace function api.delete_team(team_id integer) returns json
language plpgsql security definer set search_path = '' as $$
declare
  me text := private.request_user();
begin
  perform private.require_manager(delete_team.team_id);
  perform set_config('ba_recard.maintenance', 'on', true);
  update api.cards c set team_id = null, created_by = coalesce(c.created_by, me)
    where c.team_id = delete_team.team_id;
  update api.specs s set team_id = null, created_by = coalesce(s.created_by, me)
    where s.team_id = delete_team.team_id;
  delete from private.teams t where t.id = delete_team.team_id;
  perform set_config('ba_recard.maintenance', 'off', true);
  return private.overview();
end $$;

-- POST /rpc/add_team_member {"team_id", "username"} -> admin_overview; its manager
--   unknown account -> 404 "account"
create or replace function api.add_team_member(team_id integer, username text) returns json
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_manager(add_team_member.team_id);
  if not exists (select from private.accounts a where a.username = add_team_member.username) then
    raise sqlstate 'PT404' using message = 'account';
  end if;
  insert into private.team_members (team_id, username)
    values (add_team_member.team_id, add_team_member.username)
    on conflict do nothing;
  return private.overview();
end $$;

-- POST /rpc/remove_team_member {"team_id", "username"} -> true; its manager,
--   or the member itself (leaving). What the member made stays in the team.
create or replace function api.remove_team_member(team_id integer, username text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if remove_team_member.username is distinct from private.request_user() then
    perform private.require_manager(remove_team_member.team_id);
  end if;
  delete from private.team_members m
    where m.team_id = remove_team_member.team_id and m.username = remove_team_member.username;
  return true;
end $$;

-- functions of the account system before 2026-11-30
drop function if exists private.guard_card_delete();

reset role;

-- 2026-11-30: cards and specializations became private to their makers and
-- teams. Everything made before then goes into one team with every account
-- of that time, so nobody loses sight of anything. Versions and dates stay
-- as they were (triggers off), so pages open at that moment can still save.
do $$
declare
  team integer;
  boss text;
begin
  if exists (select from private.settings where key = 'teams_since') then
    return;
  end if;
  insert into private.settings (key, value) values ('teams_since', now()::text);
  if not exists (select from api.cards where team_id is null)
     and not exists (select from api.specs where team_id is null) then
    return;
  end if;
  select a.username into boss from private.accounts a
    order by a.role = 'superadmin' desc, a.created_at limit 1;
  insert into private.teams (name, created_by) values ('原共享卡库', boss) returning id into team;
  insert into private.team_members (team_id, username) select team, a.username from private.accounts a;
  perform set_config('session_replication_role', 'replica', true);
  update api.cards set team_id = team where team_id is null;
  update api.specs set team_id = team where team_id is null;
  perform set_config('session_replication_role', 'origin', true);
end $$;

-- Privileges: nothing for anyone by default ...
revoke all on all functions in schema api, private from public;
alter default privileges for role ba_recard_owner revoke execute on functions from public;
revoke all on all tables in schema api, private from public;

-- ... then exactly what each request role needs
grant usage on schema api to ba_recard_anon, ba_recard_editor;
-- the request check and the row-level security tests run as the request role
grant usage on schema private to ba_recard_anon, ba_recard_editor;
grant execute on function private.check_request() to ba_recard_anon, ba_recard_editor;
grant execute on function private.can_see(text, integer), private.can_place(integer) to ba_recard_editor;
grant execute on function api.login(text, text) to ba_recard_anon, ba_recard_editor;
grant execute on function api.register(text, text, text, text) to ba_recard_anon, ba_recard_editor;
grant execute on function api.me(), api.my_teams(), api.set_display_name(text), api.change_password(text, text),
  api.set_card_specs(uuid, integer[]), api.move_spec(integer, integer, boolean),
  api.admin_overview(), api.admin_reset_password(text, text), api.admin_set_role(text, text),
  api.admin_delete_account(text, boolean), api.create_team(text), api.rename_team(integer, text),
  api.delete_team(integer), api.add_team_member(integer, text), api.remove_team_member(integer, text)
  to ba_recard_editor;
grant select, insert, update, delete on api.cards, api.specs to ba_recard_editor;
grant usage on sequence api.specs_id_seq to ba_recard_editor;
-- tier lists: row-level security lets only administrators in
grant execute on function private.request_is_admin(), api.save_tier_boards(jsonb) to ba_recard_editor;
grant select, insert, update, delete on api.tier_boards to ba_recard_editor;
grant usage on sequence api.tier_boards_id_seq to ba_recard_editor;

-- let a running PostgREST pick up the changes
notify pgrst, 'reload schema';
