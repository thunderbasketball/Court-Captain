-- Public page step 3 (Earl, Dec 27): up to 6 photos on an organization's About card, shrunk in the browser before
-- upload (JPEG, WebP or PNG, 400 KB at most each). Owners and Admins add, remove and reorder them; who added each and when.
create table if not exists org_public_photos (
  id bigint generated always as identity primary key,
  org text not null references organizations(slug) on update cascade on delete cascade,
  position int not null,
  bytes bytea not null,
  type text not null check (type in ('image/jpeg', 'image/webp', 'image/png')),
  added_by text not null,
  added_at timestamptz not null default now()
);
create index if not exists org_public_photos_org on org_public_photos (org, position);
alter table org_public_photos enable row level security;
revoke all on org_public_photos from anon, authenticated;
revoke all on sequence org_public_photos_id_seq from anon, authenticated;
