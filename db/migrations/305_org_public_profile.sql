-- Public page step 2, part 1 (Earl, Dec 27): what an organization's Owners and Admins write for its public page:
-- a tagline, About, and links (website, Facebook, Instagram, X, YouTube, email). Who saved it last and when.
create table if not exists org_public_profile (
  org text primary key references organizations(slug) on update cascade on delete cascade,
  tagline text check (char_length(tagline) <= 80),
  about text check (char_length(about) <= 1500),
  links jsonb not null default '{}'::jsonb,
  updated_by text not null,
  updated_at timestamptz not null default now()
);
alter table org_public_profile enable row level security;
revoke all on org_public_profile from anon, authenticated;
