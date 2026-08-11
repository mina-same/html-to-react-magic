-- ============================================================
-- SAAID PLATFORM — schema for the self-hosted Postgres database
-- Applied idempotently by `npm run db:migrate` (server/src/db/migrate.ts).
-- ============================================================

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ============================================================
-- 1. Users — merges Supabase's auth.users + profiles into one table.
--    Association accounts and admin accounts are rows here directly;
--    employee accounts point back at their association via assoc_id.
-- ============================================================
create table if not exists public.users (
  id            uuid primary key default gen_random_uuid(),
  email         text not null,
  password_hash text,              -- null for Google-only accounts
  google_id     text unique,
  role          text not null default 'association'
                check (role in ('admin','association','employee')),
  assoc_name    text,
  assoc_id      uuid references public.users(id) on delete cascade,
  created_at    timestamptz not null default now()
);

create unique index if not exists users_email_unique on public.users (lower(email));
create index if not exists users_assoc_id_idx on public.users (assoc_id);

-- ============================================================
-- 2. Sessions — server-side, revocable (unlike a stateless JWT).
--    `id` stores sha256(raw cookie token), never the raw token itself.
-- ============================================================
create table if not exists public.sessions (
  id         text primary key,
  user_id    uuid not null references public.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists sessions_user_id_idx on public.sessions (user_id);
create index if not exists sessions_expires_at_idx on public.sessions (expires_at);

-- ============================================================
-- 3. Influencers (global, managed by admins)
-- ============================================================
create table if not exists public.influencers (
  id         serial primary key,
  name       text not null,
  platform   text not null,
  followers  integer not null default 0,
  engagement numeric(5,2) not null default 0,
  status     text not null default 'active' check (status in ('active','pending','ended')),
  campaigns  integer not null default 0,
  niche      text not null default '',
  notes      text not null default '',
  base_price integer not null default 500,
  bio               text not null default '',
  location          text not null default '',
  audience          text not null default '',
  instagram_handle  text not null default '',
  x_handle          text not null default '',
  tiktok_handle     text not null default '',
  youtube_handle    text not null default '',
  snapchat_handle   text not null default '',
  website           text not null default '',
  email             text not null default '',
  phone             text not null default '',
  created_at timestamptz not null default now()
);

-- ============================================================
-- 4. Employees (per association)
-- ============================================================
create table if not exists public.employees (
  id         serial primary key,
  assoc_id   uuid not null references public.users(id) on delete cascade,
  user_id    uuid references public.users(id) on delete set null,
  email      text,
  name       text not null,
  role       text not null default '',
  status     text not null default 'active' check (status in ('active','away','off')),
  color      text not null default '#2d7a52',
  created_at timestamptz not null default now()
);

create index if not exists employees_assoc_id_idx on public.employees (assoc_id);

-- ============================================================
-- 5. Tasks (per association)
-- ============================================================
create table if not exists public.tasks (
  id         serial primary key,
  assoc_id   uuid not null references public.users(id) on delete cascade,
  title      text not null,
  status     text not null default 'todo' check (status in ('todo','doing','review','done')),
  urgency    text not null default 'normal' check (urgency in ('urgent','high','normal','low')),
  deadline   date,
  assignee   integer references public.employees(id) on delete set null,
  category   text not null default 'عام',
  notes      text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists tasks_assoc_id_idx on public.tasks (assoc_id);

-- ============================================================
-- 6. Donations (per association)
-- ============================================================
create table if not exists public.donations (
  id              serial primary key,
  assoc_id        uuid not null references public.users(id) on delete cascade,
  donation_number text not null default '',
  name            text not null,
  phone           text not null default '',
  project_name    text not null default '',
  amount          integer not null,
  payment_method  text not null default 'نقد',
  bank            text not null default '',
  account_number  text not null default '',
  status          text not null default 'pending' check (status in ('completed','pending')),
  source          text not null default '',
  date            date not null default current_date,
  created_at      timestamptz not null default now()
);

create index if not exists donations_assoc_id_idx on public.donations (assoc_id);

-- ============================================================
-- 7. Campaigns (per association)
-- ============================================================
create table if not exists public.campaigns (
  id         serial primary key,
  assoc_id   uuid not null references public.users(id) on delete cascade,
  title      text not null,
  status     text not null default 'draft' check (status in ('draft','active','paused','ended')),
  budget     integer not null default 0,
  reach      text not null default '—',
  start_date date,
  created_at timestamptz not null default now()
);

create index if not exists campaigns_assoc_id_idx on public.campaigns (assoc_id);

-- ============================================================
-- 8. Campaign Requests (association → influencer)
-- ============================================================
create table if not exists public.campaign_requests (
  id            serial primary key,
  assoc_id      uuid not null references public.users(id) on delete cascade,
  influencer_id integer not null references public.influencers(id) on delete cascade,
  type          text not null default 'خيرية',
  budget        integer not null,
  start_date    date not null,
  duration      text not null default 'أسبوع',
  message       text not null,
  status        text not null default 'pending'
                check (status in ('pending','approved','rejected','matched','completed')),
  created_at    timestamptz not null default now()
);

create index if not exists campaign_requests_assoc_id_idx on public.campaign_requests (assoc_id);
create index if not exists campaign_requests_status_idx on public.campaign_requests (status);

-- ============================================================
-- 9. Associations (extended org profile)
-- ============================================================
create table if not exists public.associations (
  id             uuid primary key references public.users(id) on delete cascade,
  license        text not null default '',
  region         text not null default '',
  phone          text not null default '',
  email          text not null default '',
  description    text not null default '',
  status         text not null default 'active'
                 check (status in ('active','new','pending','suspended')),
  verified       boolean not null default false,
  ai_summary     text,
  ai_ideas       jsonb,
  ai_pain_points jsonb,
  ai_content     jsonb,
  pdf_url        text,
  ai_brand       text,
  openai_file_id text,
  logo_url       text,
  updated_at     timestamptz not null default now()
);

drop trigger if exists set_associations_updated_at on public.associations;
create trigger set_associations_updated_at
  before update on public.associations
  for each row execute procedure public.set_updated_at();

-- ============================================================
-- 10. Matches (org ↔ influencer partnerships, admin-managed)
-- ============================================================
create table if not exists public.matches (
  id            serial primary key,
  assoc_id      uuid not null references public.users(id) on delete cascade,
  influencer_id integer not null references public.influencers(id) on delete cascade,
  status        text not null default 'active' check (status in ('active','pending','completed')),
  start_date    date not null default current_date,
  budget        integer not null default 0,
  notes         text not null default '',
  created_at    timestamptz not null default now()
);

create index if not exists matches_assoc_id_idx on public.matches (assoc_id);

-- ============================================================
-- 11. Platform settings (admin key/value store)
-- ============================================================
create table if not exists public.platform_settings (
  key        text primary key,
  value      text not null default '',
  updated_at timestamptz not null default now()
);

drop trigger if exists set_platform_settings_updated_at on public.platform_settings;
create trigger set_platform_settings_updated_at
  before update on public.platform_settings
  for each row execute procedure public.set_updated_at();

-- ============================================================
-- 12. Content generations (AI-drafted post/story/donation/video content)
-- ============================================================
create table if not exists public.content_generations (
  id          serial primary key,
  assoc_id    uuid not null references public.users(id) on delete cascade,
  prompt      text not null default '',
  content     jsonb not null default '{}'::jsonb,
  tokens_used integer not null default 0,
  created_at  timestamptz not null default now()
);

create index if not exists content_generations_assoc_id_idx on public.content_generations (assoc_id);

-- ============================================================
-- 13. AI usage log
-- ============================================================
create table if not exists public.ai_usage (
  id          bigint generated always as identity primary key,
  assoc_id    uuid not null references public.users(id) on delete cascade,
  feature     text not null,
  model       text not null,
  tokens_used integer not null default 0,
  created_at  timestamptz not null default now()
);

create index if not exists ai_usage_assoc_id_idx on public.ai_usage (assoc_id);

-- ============================================================
-- 14. Image generation jobs (async AI image generation queue)
-- ============================================================
create table if not exists public.image_generation_jobs (
  id            uuid primary key default gen_random_uuid(),
  assoc_id      uuid not null references public.associations(id) on delete cascade,
  content_id    integer not null references public.content_generations(id) on delete cascade,
  tab           text not null check (tab in ('post','story','donation','video')),
  request_id    uuid not null,
  prompt        text not null,
  status        text not null default 'queued'
                check (status in ('queued','processing','completed','failed')),
  image_path    text,
  error_message text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create unique index if not exists image_generation_jobs_request_idx
  on public.image_generation_jobs (assoc_id, request_id);
create index if not exists image_generation_jobs_content_id_idx
  on public.image_generation_jobs (content_id);

drop trigger if exists set_image_generation_jobs_updated_at on public.image_generation_jobs;
create trigger set_image_generation_jobs_updated_at
  before update on public.image_generation_jobs
  for each row execute procedure public.set_updated_at();
