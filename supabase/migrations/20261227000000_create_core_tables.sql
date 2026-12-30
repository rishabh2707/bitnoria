-- Bitnoria core schema: users, courses, modules, ratings.
--
-- Readers sign in with Firebase (Google). Supabase accepts Firebase ID tokens once
-- Authentication -> Sign In / Providers -> Third-party Auth -> Firebase is enabled
-- for project "bitnoria-41065"; the Firebase UID is then the JWT "sub" claim.
--
-- Access model:
--   courses, modules  public read; written only from the dashboard / service role
--   ratings           public read; signed-in users manage only their own
--   users             private; signed-in users see and edit only their own profile

create extension if not exists moddatetime with schema extensions;

-- Firebase UID of the caller, or null if the token isn't from our Firebase project.
create or replace function public.firebase_uid()
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when auth.jwt() ->> 'iss' = 'https://securetoken.google.com/bitnoria-41065'
     and auth.jwt() ->> 'aud' = 'bitnoria-41065'
    then auth.jwt() ->> 'sub'
  end
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.users (
  id           text primary key,                -- Firebase UID
  email        text,
  display_name text,
  photo_url    text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table public.courses (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique,            -- e.g. 'elasticsearch'
  title        text not null,
  description  text,
  category     text not null,                   -- e.g. 'big-data'
  icon         text,
  path         text not null unique,            -- site URL of the first page
  is_published boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table public.modules (
  id                uuid primary key default gen_random_uuid(),
  course_id         uuid not null references public.courses (id) on delete cascade,
  slug              text not null,              -- e.g. '01-introduction'
  title             text not null,
  phase             text,                       -- e.g. 'Phase 1 – Fundamentals'
  position          integer not null check (position > 0),
  path              text not null unique,       -- site URL of the page
  read_time_minutes integer check (read_time_minutes > 0),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (course_id, slug),
  unique (course_id, position),
  unique (id, course_id)                        -- target for ratings' composite FK
);

create table public.ratings (
  id         uuid primary key default gen_random_uuid(),
  user_id    text not null references public.users (id) on delete cascade,
  course_id  uuid not null references public.courses (id) on delete cascade,
  module_id  uuid,                              -- null = rating for the whole course
  rating     smallint not null check (rating between 1 and 5),
  review     text check (char_length(review) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A module rating must belong to the same course.
  foreign key (module_id, course_id) references public.modules (id, course_id) on delete cascade,
  -- One rating per user per course, and per module.
  unique nulls not distinct (user_id, course_id, module_id)
);

create index ratings_course_id_idx on public.ratings (course_id);
create index ratings_module_id_idx on public.ratings (module_id);

-- Keep updated_at current.
create trigger set_updated_at before update on public.users
  for each row execute procedure extensions.moddatetime (updated_at);
create trigger set_updated_at before update on public.courses
  for each row execute procedure extensions.moddatetime (updated_at);
create trigger set_updated_at before update on public.modules
  for each row execute procedure extensions.moddatetime (updated_at);
create trigger set_updated_at before update on public.ratings
  for each row execute procedure extensions.moddatetime (updated_at);

-- ---------------------------------------------------------------------------
-- Privileges: grant only what the policies below need.
-- ---------------------------------------------------------------------------

revoke all on public.users, public.courses, public.modules, public.ratings from anon, authenticated;

grant select on public.courses, public.modules, public.ratings to anon, authenticated;
grant select, insert, update on public.users to authenticated;
grant insert, update, delete on public.ratings to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.users   enable row level security;
alter table public.courses enable row level security;
alter table public.modules enable row level security;
alter table public.ratings enable row level security;

-- users
create policy "Users can view their own profile"
  on public.users for select to authenticated
  using (id = (select public.firebase_uid()));

create policy "Users can create their own profile"
  on public.users for insert to authenticated
  with check (id = (select public.firebase_uid()));

create policy "Users can update their own profile"
  on public.users for update to authenticated
  using (id = (select public.firebase_uid()))
  with check (id = (select public.firebase_uid()));

-- courses
create policy "Published courses are public"
  on public.courses for select to anon, authenticated
  using (is_published);

-- modules
create policy "Modules of published courses are public"
  on public.modules for select to anon, authenticated
  using (exists (
    select 1 from public.courses c
    where c.id = course_id and c.is_published
  ));

-- ratings
create policy "Ratings are public"
  on public.ratings for select to anon, authenticated
  using (true);

create policy "Users can add their own ratings"
  on public.ratings for insert to authenticated
  with check (user_id = (select public.firebase_uid()));

create policy "Users can update their own ratings"
  on public.ratings for update to authenticated
  using (user_id = (select public.firebase_uid()))
  with check (user_id = (select public.firebase_uid()));

create policy "Users can delete their own ratings"
  on public.ratings for delete to authenticated
  using (user_id = (select public.firebase_uid()));
