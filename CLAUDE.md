# Thunder Basketball App

Web app for Thunder Basketball (youth basketball). Rebuild of the Google Apps Script + Sheets version.
**SPEC.md is the source of truth for behavior.** Read it before changing features.

Stack: Next.js + Supabase (Postgres), email via Resend. Built and run locally for now; hosting decided later.
Secrets live only in `.env.local` (never committed, never pasted into chat). The app is the only source for users and roles (Thunder and Scenic City); the old MasterAuth sheet sync is retired.

@AGENTS.md

## Commands
- Phone app (iPhone + Android): Expo in `mobile/` (see `mobile/README.md`), its own package.json, lint and tsc; the website's tsc/lint/tests skip it. It calls `app/api/mobile/*`, which use the same `lib/` rules; the session token travels as `Authorization: Bearer` (`phoneUser()` in `lib/auth/server.ts`).
- `npm run dev` — run locally at http://localhost:3000
- `npm test` — run tests (Vitest; tests live next to code as `*.test.ts`). Takes ~90 s, 4 files at once.
- Tests use a free Postgres on this Mac (since Dec 20, 2026; Homebrew `postgresql@17`, started with `brew services start postgresql@17`), database `thunder_test`, never the live one: `TEST_DATABASE_URL=postgresql://earlepps@localhost:5432/thunder_test?sslmode=disable` in `.env.local`. It needs Supabase's roles once: `create role anon nologin; create role authenticated nologin; create role service_role nologin; create role authenticator nologin;`. Without `TEST_DATABASE_URL`, database tests are off (`vitest.config.ts`). The live site (Netlify) uses the Transaction pooler (port 6543).
- `npx tsc --noEmit` and `npm run lint` — type check and lint
- `npm run db:migrate` — apply new `db/migrations/*.sql` files
- `npm run user -- list | add <cell> <first> <last> [email] | director <cell> | admin <cell> | delete <cell>` — test accounts; `admin` makes a CourtCaptain Admin (platform page `/platform`)
- `npm run import:teamsnap -- --sheet [--dry-run]` (or a `"data/import/<file>.csv"` path) — replace registrations from the Winter Registrations sheet's TeamSnapAPI tab (all columns kept; birthdates shifted +1 day when TeamSnap shows an evening time)
- `npm run fastbreak -- [--dry-run | --preview <id>,<id>,... [--new-clubs]]` — add outside clubs' teams registered in FastBreak Compete to Scenic City's current League (rules in `lib/fastbreak/sync.ts`; `FASTBREAK_DOMAIN` + `FASTBREAK_API_KEY` in `.env.local`).
- `npm run import:practice -- [--dry-run]` — import Gyms, PracticeSlots, BlackOuts tabs; safe to re-run (existing slots left alone). Booking rules live in `lib/practice/booking.ts`; times are Eastern via `lib/time.ts`.
- `npm run import:evaluations -- [--dry-run]` — import the sheet's Evaluations tab; safe to re-run (cards already in the app left alone). Rules in `lib/evaluations.ts`.
- `npm run import:teams -- [--dry-run]` — import the sheet's Teams tab; safe to re-run (keeps existing teams, adds staff who now exist). Staff matched by CoachID to users, else to a registration parent's cell (creates their login).
- Google Sheets: read as service account `thunder-sheets@thunderapp-513001.iam.gserviceaccount.com` via `lib/google/sheets.ts`; key in `data/google-service-account.json` locally, or the `GOOGLE_SERVICE_ACCOUNT_JSON` setting on a host like Netlify (never print or paste it); sheet links in `.env.local` (`REGISTRATIONS_SHEET`). Share each sheet with that email.
- While the server runs, `instrumentation.ts` syncs registrations from the sheet every `REGISTRATIONS_SYNC_MINUTES` (default 5) via `lib/teamsnap/sync.ts`: replaces only when the tab changed, never on parse errors or a >50% drop; status in the `sync_status` table, shown on the Players page. Backup: `AppHeader` calls `syncIfStale()` via `after()`, so any page view refreshes a stale sync (the timer only starts when the server starts).
- Announcements (`lib/announcements.ts`): the unread emails (`lib/notify/scheduler.ts`) are off since Nov 24, 2026 (not started by `instrumentation.ts`; may be revisited); `APP_URL` is the link in those emails.
- Slow spots: `npm run dev` prints every page (GET) and action (POST) with its time; `lib/db.ts` also logs any query over `SLOW_QUERY_MS` (default 500 ms) as `[slow query]` with the start of its SQL (never values), there and in the host's function logs; "(waited behind n other queries…)" means it sat in line for one of the pool's 5 connections, not that the query itself is slow. An organization's features are read once per page load (`orgFeatureKeys`, React `cache`); anything that changes them calls `featuresChanged()`. Role checks (`isOrgAdmin`, `isOrgOwner`, `orgHasArea`, `isPlatformAdmin`) are read once per page render via `lib/request-memo.ts` (never in actions or transactions). `npm run dev` uses 10 connections (`DB_POOL_MAX`), a host and scripts 5; the Session pooler allows 15 in all. `DB_PROFILE=true` in `.env.local` prints a `[db profile]` summary after each burst of queries (count, time, most repeated).
- `data/` holds real exports with personal info: gitignored, never commit or paste it
- Database access is server-only via `lib/db.ts` (pg pool on `DATABASE_URL`, Supabase Session pooler).
  Tables live in `public` (visible in the Supabase dashboard), locked: every new table needs `enable row level security` + `revoke all ... from anon, authenticated` (see 003_lock_tables.sql). Tests run in a throwaway `app_test_*` schema.
- Business rules live in plain functions (e.g. `lib/auth/service.ts`) that take `deps` (pool, email, clock) so tests can drive them; server actions in `app/**/actions.ts` are thin wrappers.
- Gym locations: Google Places (New), asked from the server only (`lib/places.ts`) with `GOOGLE_PLACES_API_KEY` in `.env.local` (and the host's settings). Without it, location search says it isn't set up; everything else works. Tests fake Google's answers.
- Email goes through Gmail (`GMAIL_USER` + `GMAIL_APP_PASSWORD`, a Google app password) or else Resend (`lib/email.ts`). With neither set, emails (and their codes) print in the `npm run dev` terminal. `npm run email:test -- <address>` sends a test email.

## How I like to work
- **Every change people would notice goes in What's New** (`lib/whats-new.ts`): an item in the coming version with who it's for, what it's for and how to use it (numbers are Version.Major.Minor.Fix, e.g. 1.7.11.1: a new number once the newest one is live; Fix for corrections only; the Version part only when Earl says), package.json's version to match; and Support's articles (`lib/support-library.ts`) updated with it.
- Work one step at a time. After each change, tell me exactly how to test it, then wait for my OK.
- Write tests for the login flow and the booking limits. Run them before telling me something works.
- Keep explanations short and plain. I'm the organization's director, not a full-time developer.
- Mobile-first: coaches use this on their phones. Keep it fast.
- Any sheet or table the app shows stays sorted, with who did it recorded (Booked By, Rostered By).

## Non-negotiable rules
- Every server endpoint checks the session and role on the server. Never trust the browser for role, team, name, or Director status.
- Roles are re-read from the user record on every request.
- Escape all user text before rendering it as HTML.
- Validate all input on the server. Guard against formula injection (`= + - @`) on anything written to Sheets or CSV.
- Writes that can collide (bookings, rosters, codes, PIN tries) run in a transaction.
- A Director manages only their own organization (Thunder or Scenic City; SPEC section 13). Check the role in that organization on the server.
- Find practice slots by Gym + Court + Time, never by position.
