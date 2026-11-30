-- An official marked Inactive by the group's Owners, Admins or Directors of Officials (SPEC.md section 14, Officials):
-- listed apart (the Inactive card) and not scheduled to games; who and when kept. Null: active.
alter table org_officials add column inactive_by text, add column inactive_at timestamptz;
