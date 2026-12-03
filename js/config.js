// Supabase connection for the sweepstake (its own project, separate from Oche).
// The publishable/anon key is meant to be public: who can change data is decided
// by the row-level security rules in supabase/schema.sql (only users in the admins table).
//
// Leave both blank to run in "this browser only" mode (data kept in localStorage,
// you are always the admin) — handy for trying things out.
export const SUPABASE_URL = 'https://sznagcuwkqjqgmjdjyro.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_qsTbJhXFw-Oq5dlPkXcULQ_t8YBMHsO';
