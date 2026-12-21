-- Family accounts (Earl, Dec 21: Spring registration): a parent logs in (or creates their family account), adds their
-- children, and registers them for tryouts. A family's players, shared by every parent (guardian) on them by cell.
-- Players from TeamSnap registrations come in as family players the first time they're registered or edited
-- (registration_id), and still sign every waiver.
create table if not exists family_players (
  id              bigserial primary key,
  org             text not null,
  first_name      text not null check (length(first_name) between 1 and 40),
  last_name       text not null check (length(last_name) between 1 and 40),
  birthdate       date not null,
  gender          text not null check (gender in ('Boys', 'Girls')),
  grade           text not null check (grade ~ '^(K|[1-9]|1[0-2])$'), -- this school year's
  school          text check (school is null or length(school) between 1 and 80),
  street          text check (street is null or length(street) between 3 and 100),
  city            text check (city is null or length(city) between 2 and 60),
  state           text check (state is null or state ~ '^[A-Z]{2}$'),
  zip             text check (zip is null or zip ~ '^[0-9]{5}(-[0-9]{4})?$'),
  medical         text check (medical is null or length(medical) <= 400),
  registration_id text, -- the TeamSnap registration it came from
  created_by      text not null,
  created_at      timestamptz not null default now(),
  updated_by      text,
  updated_at      timestamptz
);
create unique index if not exists family_players_who on family_players (org, lower(first_name), lower(last_name), birthdate);
create unique index if not exists family_players_registration on family_players (org, registration_id);

create table if not exists family_guardians (
  player_id bigint not null references family_players(id) on delete cascade,
  cell      text not null check (cell ~ '^[0-9]{10}$'),
  role      text check (role is null or role in ('Father', 'Mother', 'Step-Father', 'Step-Mother', 'Guardian')),
  added_by  text not null,
  added_at  timestamptz not null default now(),
  primary key (player_id, cell)
);
create index if not exists family_guardians_cell on family_guardians (cell);

alter table tryout_signups add column if not exists family_player_id bigint references family_players(id) on delete set null;

alter table family_players enable row level security;
alter table family_guardians enable row level security;
revoke all on family_players from anon, authenticated;
revoke all on family_guardians from anon, authenticated;
revoke all on sequence family_players_id_seq from anon, authenticated;
