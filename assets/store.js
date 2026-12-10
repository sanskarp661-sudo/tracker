/* Data layer. Same API for Supabase (live site) and the browser (demo mode). */
(function () {
  const TABLES = ['accounts', 'categories', 'transactions', 'card_bills', 'recurring', 'investments', 'ledger', 'budgets'];
  const ORDER = { accounts: 'sort', categories: 'sort', transactions: 'date', card_bills: 'statement_month', recurring: 'created_at',
    investments: 'created_at', ledger: 'created_at', budgets: 'category' };
  const DEFAULT_EXPENSE = ['Food & Dining', 'Groceries', 'Fuel & Transport', 'Shopping', 'Bills & Utilities', 'Rent', 'Health', 'Entertainment',
    'Travel', 'Education', 'Personal Care', 'EMI', 'Subscriptions', 'Gifts & Donations', 'Business', 'Other Expense'];
  const DEFAULT_INCOME = ['Salary', 'Business Income', 'Interest', 'Cashback & Rewards', 'Other Income'];
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2));

  // ---------- Supabase ----------
  function SupabaseStore(cfg) {
    const client = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    const check = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
    return {
      mode: 'live',
      client,
      async session() { return (await client.auth.getSession()).data.session; },
      onAuth(cb) { client.auth.onAuthStateChange((e, s) => cb(s, e)); },
      async signUp(email, password, fullName) {
        return check(await client.auth.signUp({ email, password, options: { data: { full_name: fullName }, emailRedirectTo: location.origin + location.pathname } }));
      },
      async signIn(email, password) { return check(await client.auth.signInWithPassword({ email, password })); },
      async signInGoogle() { return check(await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } })); },
      async resetPassword(email) { return check(await client.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname + '#/reset' })); },
      async updatePassword(password) { return check(await client.auth.updateUser({ password })); },
      async signOut() { await client.auth.signOut(); },
      async profile(uid) { return check(await client.from('profiles').select('*').eq('id', uid).maybeSingle()); },
      async saveProfile(uid, patch) { return check(await client.from('profiles').upsert({ id: uid, ...patch }).select().single()); },
      async loadAll() {
        const out = {};
        await Promise.all(TABLES.map(async (t) => {
          out[t] = check(await client.from(t).select('*').order(ORDER[t], { ascending: t !== 'transactions' }).limit(10000));
        }));
        return out;
      },
      async insert(t, row) { delete row.id; return check(await client.from(t).insert(row).select().single()); },
      async update(t, id, patch) { delete patch.id; delete patch.user_id; return check(await client.from(t).update(patch).eq('id', id).select().single()); },
      async remove(t, id) { check(await client.from(t).delete().eq('id', id)); },
      async wipe() { for (const t of TABLES) if (t !== 'categories' && t !== 'budgets') check(await client.from(t).delete().not('id', 'is', null)); },
    };
  }

  // ---------- Browser (demo) ----------
  function LocalStore() {
    const KEY = 'tallyup-demo-v1';
    const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { return null; } };
    const write = (db) => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* storage full or blocked */ } };
    let mem = read();
    const fresh = () => {
      const db = { user: null, profile: null };
      TABLES.forEach((t) => (db[t] = []));
      DEFAULT_EXPENSE.forEach((c, i) => { db.categories.push({ id: uuid(), name: c, kind: 'expense', sort: i }); db.budgets.push({ id: uuid(), category: c, monthly_limit: 0 }); });
      DEFAULT_INCOME.forEach((c, i) => db.categories.push({ id: uuid(), name: c, kind: 'income', sort: 50 + i }));
      db.categories.push({ id: uuid(), name: 'Transfer / Payment', kind: 'transfer', sort: 99 });
      return db;
    };
    if (!mem) mem = fresh();
    const save = () => write(mem);
    let listener = () => {};
    return {
      mode: 'demo',
      async session() { return mem.user ? { user: mem.user } : null; },
      onAuth(cb) { listener = cb; },
      async signUp(email, password, fullName) {
        mem = fresh(); mem.user = { id: 'demo', email }; mem.profile = { id: 'demo', full_name: fullName || email.split('@')[0], currency: 'INR' };
        save(); listener({ user: mem.user }); return { user: mem.user, session: { user: mem.user } };
      },
      async signIn(email) {
        if (!mem.user) { mem.user = { id: 'demo', email }; mem.profile = { id: 'demo', full_name: email.split('@')[0], currency: 'INR' }; }
        save(); listener({ user: mem.user }); return { user: mem.user };
      },
      async signInGoogle() { throw new Error('Google sign-in works on the live site once Supabase is connected.'); },
      async resetPassword() { throw new Error('Password reset works on the live site once Supabase is connected.'); },
      async updatePassword() { return true; },
      async signOut() { mem.user = null; save(); listener(null); },
      async profile() { return mem.profile; },
      async saveProfile(_uid, patch) { mem.profile = { ...mem.profile, ...patch }; save(); return mem.profile; },
      async loadAll() { const o = {}; TABLES.forEach((t) => (o[t] = JSON.parse(JSON.stringify(mem[t])))); return o; },
      async insert(t, row) { const r = { ...row, id: uuid() }; mem[t].push(r); save(); return r; },
      async update(t, id, patch) { const r = mem[t].find((x) => x.id === id); Object.assign(r, patch); save(); return { ...r }; },
      async remove(t, id) { mem[t] = mem[t].filter((x) => x.id !== id); save(); },
      async wipe() { ['accounts', 'transactions', 'card_bills', 'recurring', 'investments', 'ledger'].forEach((t) => (mem[t] = [])); save(); },
      async loadSample(data) { TABLES.forEach((t) => { if (data[t]) mem[t] = JSON.parse(JSON.stringify(data[t])); }); save(); },
    };
  }

  window.Store = { create(cfg) { return cfg && cfg.SUPABASE_URL && window.supabase ? SupabaseStore(cfg) : LocalStore(); }, TABLES };
})();
