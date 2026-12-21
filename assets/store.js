/* Data layer. Same API for Supabase (live site) and the browser (demo mode). */
(function () {
  const TABLES = ['accounts', 'categories', 'transactions', 'card_bills', 'recurring', 'investments', 'ledger', 'budgets', 'goals', 'rules', 'snapshots'];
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
          try { out[t] = check(await client.from(t).select('*').order(ORDER[t] || 'created_at', { ascending: t !== 'transactions' }).limit(10000)); } catch (e) { out[t] = []; }
        }));
        return out;
      },
      async insert(t, row) { delete row.id; return check(await client.from(t).insert(row).select().single()); },
      async update(t, id, patch) { delete patch.id; delete patch.user_id; return check(await client.from(t).update(patch).eq('id', id).select().single()); },
      async remove(t, id) { check(await client.from(t).delete().eq('id', id)); },
      async wipe() { for (const t of TABLES) if (t !== 'categories' && t !== 'budgets') check(await client.from(t).delete().not('id', 'is', null)); },
    };
  }

  // ---------- PHP + MySQL (Hostinger) ----------
  function PhpStore(cfg) {
    const base = cfg.API_URL;
    let user = null, listener = () => {}, book = null;
    async function call(action, body, method, extra) {
      let res;
      const headers = { 'X-TallyUp': '1' };
      if (book) headers['X-Book'] = book;
      const isForm = body instanceof FormData;
      if (!isForm) headers['Content-Type'] = 'application/json';
      try {
        res = await fetch(base + '?action=' + action + (extra || ''), { method: method || 'POST', credentials: 'same-origin',
          headers, body: method === 'GET' ? undefined : isForm ? body : JSON.stringify(body || {}) });
      } catch (e) { throw new Error('Could not reach the server. Check your internet connection and try again.'); }
      let data = null;
      try { data = await res.json(); } catch (e) { throw new Error('The server sent an unexpected reply (' + res.status + '). Check that PHP is enabled and api/config.php is set up.'); }
      if (!res.ok) {
        if (res.status === 401 && user && action !== 'signin') { user = null; listener(null); }
        const err = new Error(data && data.error ? data.error : 'Something went wrong (' + res.status + ').');
        if (data && data.setup) { err.setup = true; err.reconnect = !!data.reconnect; }
        throw err;
      }
      return data;
    }
    const sess = () => (user ? { user } : null);
    return {
      mode: 'live',
      async session() { const r = await call('session', null, 'GET'); user = r.user; return sess(); },
      async setup(password) { return call('setup', { password }); },
      onAuth(cb) { listener = cb; },
      async signUp(email, password, fullName) { const r = await call('signup', { email, password, full_name: fullName }); user = r.user; listener(sess()); return { user, session: sess() }; },
      async signIn(email, password) { const r = await call('signin', { email, password }); user = r.user; listener(sess()); return { user }; },
      async signInGoogle() { throw new Error('Google sign-in is not available yet.'); },
      async resetPassword(email) { return call('forgot', { email }); },
      async resetWithToken(token, password) { const r = await call('reset', { token, password }); user = r.user; listener(sess()); return r; },
      async updatePassword(password) { return call('password', { password }); },
      async signOut() { try { await call('signout'); } catch (e) { /* already signed out */ } user = null; listener(null); },
      async profile() { return call('profile', {}); },
      async saveProfile(_uid, patch) { return call('profile', patch); },
      async loadAll() { return call('all', null, 'GET'); },
      async insert(t, row) { const r = { ...row }; delete r.id; return call('insert', { table: t, row: r }); },
      async update(t, id, patch) { const r = { ...patch }; delete r.id; delete r.user_id; return call('update', { table: t, id, row: r }); },
      async remove(t, id) { await call('delete', { table: t, id }); },
      async wipe() { await call('wipe'); },
      async bulkInsert(t, rows) { let n = 0; for (let i = 0; i < rows.length; i += 500) n += (await call('bulk_insert', { table: t, rows: rows.slice(i, i + 500) })).inserted; return n; },
      setBook(id) { book = id || null; },
      async books() { return call('books', null, 'GET'); },
      async shares() { return call('shares', null, 'GET'); },
      async shareAdd(email, role) { return call('share_add', { email, role }); },
      async shareRemove(id) { return call('share_remove', { id }); },
      async autolog() { return call('autolog'); },
      async snapshot(row) { return call('snapshot', row); },
      async upload(file) { const fd = new FormData(); fd.append('file', file); return call('upload', fd); },
      fileUrl(id) { return base + '?action=file&id=' + encodeURIComponent(id) + (book ? '&book=' + encodeURIComponent(book) : ''); },
      async fx(currency, baseCur) { const r = await call('fx', null, 'GET', '&base=' + encodeURIComponent(baseCur || 'INR')); return r && r.rates ? r.rates[currency] : null; },
      async backups() { return call('backups', null, 'GET'); },
      async backupGet(date) { return call('backup_get', null, 'GET', '&date=' + encodeURIComponent(date)); },
      async backupNow() { return call('backup_now'); },
      async serverInfo() { return call('server_info', null, 'GET'); },
      async aiStatus() { return call('ai_status', null, 'GET'); },
      async aiSetup(dbPassword, key) { return call('ai_setup', { db_password: dbPassword, key }); },
      async aiPlan(kind, facts) { return call('ai_plan', { kind, facts }); },
      async deleteAccount() { await call('delete_account'); user = null; listener(null); },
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
      async loadAll() { const o = {}; TABLES.forEach((t) => { mem[t] = mem[t] || []; o[t] = JSON.parse(JSON.stringify(mem[t])); }); return o; },
      async insert(t, row) { const r = { ...row, id: uuid() }; (mem[t] = mem[t] || []).push(r); save(); return r; },
      async update(t, id, patch) { const r = mem[t].find((x) => x.id === id); Object.assign(r, patch); save(); return { ...r }; },
      async remove(t, id) { mem[t] = mem[t].filter((x) => x.id !== id); save(); },
      async wipe() { ['accounts', 'transactions', 'card_bills', 'recurring', 'investments', 'ledger', 'goals', 'snapshots'].forEach((t) => (mem[t] = [])); save(); },
      async bulkInsert(t, rows) { rows.forEach((r) => mem[t].push({ ...r, id: uuid() })); save(); return rows.length; },
      async snapshot(row) { mem.snapshots = (mem.snapshots || []).filter((x) => x.month !== row.month); mem.snapshots.push({ ...row, id: uuid() }); save(); },
      async loadSample(data) { TABLES.forEach((t) => { if (data[t]) mem[t] = JSON.parse(JSON.stringify(data[t])); }); save(); },
    };
  }

  window.Store = { create(cfg) { if (cfg && cfg.API_URL) return PhpStore(cfg); return cfg && cfg.SUPABASE_URL && window.supabase ? SupabaseStore(cfg) : LocalStore(); }, TABLES };
})();
