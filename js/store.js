// Data access. Two interchangeable backends:
//  * Supabase – shared and live for everyone; only admins (supabase/schema.sql) can write
//  * Local    – this browser only (localStorage); used when js/config.js is blank
//
// Data is kept as a few JSON documents in one table:
//   'main'     – settings, participants, players and the recorded draw
//   'fixtures' – the World Championship bracket and scores
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';

export async function createStore() {
  if (!SUPABASE_URL || !SUPABASE_KEY) return localStore();
  const { createClient } = await import(SUPABASE_JS);
  const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

  return {
    mode: 'supabase',
    async loadAll() {
      const { data, error } = await sb.from('docs').select('id,data');
      if (error) throw error;
      return Object.fromEntries(data.map((r) => [r.id, r.data]));
    },
    async load(id) {
      const { data, error } = await sb.from('docs').select('data').eq('id', id).maybeSingle();
      if (error) throw error;
      return data ? data.data : null;
    },
    async save(id, data) {
      const { error } = await sb.from('docs').upsert({ id, data, updated_at: new Date().toISOString() });
      if (error) throw error;
    },
    /** cb(id) when a document changes; onResync() after the live connection comes back. */
    subscribe(cb, onResync) {
      let first = true;
      const ch = sb.channel('docs-live')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, (p) => {
          const id = (p.new && p.new.id) || (p.old && p.old.id);
          if (id) cb(id);
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') { if (!first) onResync(); first = false; }
        });
      return () => sb.removeChannel(ch);
    },
    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },
    async signOut() { await sb.auth.signOut(); },
    async isAdmin() {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) return false;
      const { data, error } = await sb.from('admins').select('user_id').eq('user_id', session.user.id).maybeSingle();
      return !error && !!data;
    },
    async email() {
      const { data: { session } } = await sb.auth.getSession();
      return session ? session.user.email : null;
    },
  };
}

function localStore() {
  const key = (id) => 'darts-sweepstake:' + id;
  const read = (id) => { try { return JSON.parse(localStorage.getItem(key(id)) || 'null'); } catch { return null; } };
  return {
    mode: 'local',
    async loadAll() { return { main: read('main'), fixtures: read('fixtures') }; },
    async load(id) { return read(id); },
    async save(id, data) { localStorage.setItem(key(id), JSON.stringify(data)); },
    subscribe(cb) {
      const h = (e) => { if (e.key && e.key.startsWith('darts-sweepstake:')) cb(e.key.slice(17)); };
      addEventListener('storage', h);
      return () => removeEventListener('storage', h);
    },
    async signIn() {},
    async signOut() {},
    async isAdmin() { return true; },
    async email() { return null; },
  };
}
