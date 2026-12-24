-- CourtUniforms (Earl, Dec 24, 2026): uniforms become their own feature, only for organizations with CourtPlayers, turned on
-- by CourtCaptain staff. Every organization that has CourtPlayers gets it now, so uniforms keep working as before (Thunder).
-- Adds only: the feature rows and one settings table. The live site ignores both until it gets the code.

insert into org_features (org, feature, source, turned_on_by)
select org, 'court-uniforms', 'setup', 'setup' from org_features where feature = 'court-players'
on conflict (org, feature) do nothing;

-- Each organization's uniform settings: the New uniform design date (a player whose last order is before it, or who never
-- ordered, is asked to order), the Uniform fee, and the sizes it offers.
create table uniform_settings (
  org          text primary key references organizations(slug) on update cascade on delete cascade,
  design_date  date,
  fee_cents    int check (fee_cents is null or fee_cents between 0 and 100000),
  sizes        text[] not null check (cardinality(sizes) between 1 and 20),
  set_by       text not null,
  set_at       timestamptz not null default now()
);

alter table uniform_settings enable row level security;
revoke all on uniform_settings from anon, authenticated;
