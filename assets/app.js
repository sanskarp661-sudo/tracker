/* TallyUp — personal finance web app. Vanilla JS, no build step. */
(function () {
  const C = window.Calc;
  const CFG = window.APP_CONFIG || {};
  const store = window.Store.create(CFG);
  const APP = CFG.APP_NAME || 'Tally Up';
  const MARK = `<img class="logo" src="assets/img/logo-dark.png?v=202612211820" alt="${APP}" width="154" height="40">`;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (v) => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const S = { session: null, profile: null, data: null, route: 'dashboard', params: {}, charts: [], month: null, txFilter: {} };
  const today = () => C.iso(new Date());
  const thisMonth = () => today().slice(0, 7);

  // ---------- formatting ----------
  let moneyFmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 });
  const money = (x) => (x === null || x === undefined || x === '' ? '—' : moneyFmt.format(C.r2(+x)));
  const money0 = (x) => (x === null || x === undefined ? '—' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: (S.profile && S.profile.currency) || 'INR', maximumFractionDigits: 0 }).format(Math.round(+x)));
  const pct = (x) => (x === null || x === undefined ? '—' : (x * 100).toFixed(x > 0 && x < 0.1 ? 1 : 0) + '%');
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fdate = (d) => { if (!d) return '—'; const x = C.toDate(d); return `${x.getDate()} ${MONTHS[x.getMonth()]} ${x.getFullYear()}`; };
  const fmonth = (mk) => { if (!mk) return '—'; const [y, m] = mk.split('-'); return `${MONTHS[+m - 1]} ${y}`; };
  const signed = (x) => `<span class="${x < 0 ? 'neg' : x > 0 ? 'pos' : ''}">${money(x)}</span>`;
  const acctName = (id) => { const a = (S.data.accounts || []).find((x) => x.id === id); return a ? a.name : ''; };

  function toast(msg, err) {
    const t = document.createElement('div');
    t.className = 'toast' + (err ? ' err' : '');
    t.setAttribute('role', 'status');
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), err ? 5000 : 2600);
  }
  const fail = (e) => { console.error(e); if (e && e.setup && typeof renderSetup === 'function') return renderSetup(e.reconnect); toast(e && e.message ? e.message : 'Something went wrong. Try again.', true); };

  // Banknote-style guilloche rosette, drawn once and reused.
  let GUILLOCHE = null;
  function guilloche() {
    if (GUILLOCHE) return GUILLOCHE;
    const cx = 300, cy = 300, paths = [];
    const ring = (R, amp, lobes, phase, steps) => {
      let d = '';
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * Math.PI * 2;
        const r = R + amp * Math.sin(lobes * t + phase) + amp * 0.35 * Math.sin((lobes * 3) * t - phase);
        d += (i ? 'L' : 'M') + (cx + r * Math.cos(t)).toFixed(1) + ' ' + (cy + r * Math.sin(t)).toFixed(1);
      }
      return d + 'Z';
    };
    const ringGroup = (cls, n, R, amp, lobes, steps) => { const p = []; for (let k = 0; k < n; k++) p.push(`<path d="${ring(R, amp, lobes, (k * Math.PI) / (n / 2), steps)}" />`); return `<g class="${cls}">${p.join('')}</g>`; };
    // Three rings, each turning on its own: outer and inner one way, middle the other way.
    paths.push(ringGroup('ring ring-outer', 18, 250, 26, 24, 720), ringGroup('ring ring-mid', 14, 150, 18, 16, 540), ringGroup('ring ring-inner', 10, 70, 12, 10, 360));
    GUILLOCHE = `<svg class="guilloche" viewBox="0 0 600 600" aria-hidden="true" focusable="false"><g fill="none" stroke="#D8B26B" stroke-width=".6" stroke-opacity=".55">${paths.join('')}</g><circle cx="300" cy="300" r="290" fill="none" stroke="#D8B26B" stroke-opacity=".35" stroke-width=".8"/></svg>`;
    return GUILLOCHE;
  }

  // ---------- options ----------
  const ACCOUNT_TYPES = ['Bank', 'Credit', 'Loan', 'Cash', 'Wallet'];
  const TX_TYPES = ['Expense', 'Income', 'Refund', 'Transfer', 'Card Bill Payment', 'Investment'];
  const INV_TYPES = ['Fixed Deposit', 'Recurring Deposit', 'Mutual Fund', 'Stocks', 'PPF', 'EPF', 'NPS', 'Gold', 'Jewellery', 'Real Estate', 'Bonds', 'Crypto', 'Other'];
  const FREQS = ['Monthly', 'Quarterly', 'Half-yearly', 'Yearly'];
  const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD', 'JPY', 'CHF', 'THB', 'NZD'];
  const allTags = () => [...new Set((S.data.transactions || []).flatMap((t) => String(t.tags || '').split(',').map((x) => x.trim()).filter(Boolean)))].sort();
  const live = () => (S.data.accounts || []).filter((a) => !a.archived).sort((a, b) => (a.sort || 0) - (b.sort || 0));
  const acctOpts = (types) => live().filter((a) => !types || types.includes(a.type)).map((a) => [a.id, a.name]);
  const catOpts = (kind) => (S.data.categories || []).filter((c) => !kind || c.kind === kind).sort((a, b) => (a.sort || 0) - (b.sort || 0)).map((c) => [c.name, c.name]);

  // Which account fields each transaction type uses.
  const TX_RULES = {
    Expense: { from: 'Paid from', to: null, cat: 'expense' },
    Income: { from: null, to: 'Received in', cat: 'income' },
    Refund: { from: null, to: 'Refunded to', cat: 'expense' },
    Transfer: { from: 'From', to: 'To', cat: null },
    'Card Bill Payment': { from: 'Paid from', to: 'Card paid', cat: null },
    Investment: { from: 'Paid from', to: null, cat: null },
  };

  // ---------- form specs ----------
  const FORMS = {
    accounts: {
      title: 'account',
      fields: [
        { k: 'name', l: 'Name', t: 'text', req: true, wide: true, ph: 'HDFC savings, Axis credit card…' },
        { k: 'type', l: 'Type', t: 'select', opts: () => ACCOUNT_TYPES.map((x) => [x, x]), def: 'Bank' },
        { k: 'opening_balance', l: (v) => (v.type === 'Credit' ? 'Amount owed at start' : v.type === 'Loan' ? 'Loan outstanding at start' : 'Opening balance'), t: 'number', def: 0,
          hint: (v) => (v.type === 'Credit' ? 'What you owed on this card on the day you start tracking.' : v.type === 'Loan' ? 'Principal still to repay on the day you start tracking.' : 'Balance on the day you start tracking.') },
        { k: 'interest_rate', l: 'Interest rate (% a year)', t: 'number', scale: 100, show: (v) => ['Credit', 'Loan'].includes(v.type), hint: (v) => (v.type === 'Credit' ? 'Card interest is usually 36–45% a year. Used by the debt planner.' : 'Used for the payoff plan and prepayment savings.') },
        { k: 'min_payment', l: (v) => (v.type === 'Loan' ? 'EMI' : 'Minimum payment a month'), t: 'number', show: (v) => ['Credit', 'Loan'].includes(v.type) },
        { k: 'credit_limit', l: 'Credit limit', t: 'number', show: (v) => v.type === 'Credit' },
        { k: 'limit_group', l: 'Shared limit name', t: 'text', list: () => [...new Set(live().map((a) => a.limit_group).filter(Boolean))], show: (v) => v.type === 'Credit',
          hint: () => 'Cards with the same name here share one limit. Leave empty if the card has its own limit.' },
        { k: 'statement_day', l: 'Statement day', t: 'number', min: 1, max: 31, show: (v) => v.type === 'Credit' },
        { k: 'due_day', l: 'Payment due day', t: 'number', min: 1, max: 31, show: (v) => v.type === 'Credit' },
        { k: 'card_kind', l: 'Kind', t: 'select', opts: () => [['', 'Guess from the name'], ['Credit card', 'Credit card'], ['Pay later', 'Pay later'], ['Credit line', 'Credit line']], show: (v) => v.type === 'Credit' },
        { k: 'network', l: 'Card network', t: 'select', opts: () => [['', 'Guess from the name'], ...['Visa', 'Mastercard', 'RuPay', 'Amex', 'Diners', 'Other'].map((x) => [x, x])], show: (v) => v.type === 'Credit' },
        { k: 'card_image', l: 'Card design (image)', t: 'file', image: true, wide: true, show: (v) => v.type === 'Credit',
          hint: () => 'Optional. Replaces the Tally Up design with your own picture (PNG or JPG, landscape). Use the design only, not a photo showing your card number. Only you can see it.' },
        { k: 'bank_logo', l: 'Bank logo (image)', t: 'file', image: true, wide: true, show: (v) => v.type === 'Credit',
          hint: () => 'Optional. Shown in the top corner of the card instead of the bank’s name. A PNG with a transparent background looks best. Only you can see it.' },
        { k: 'card_color', l: 'Card colour', t: 'select', opts: () => [['', 'Automatic'], ...Object.keys(window.TU && window.TU.CARD_COLORS || {}).map((x) => [x, x])], show: (v) => v.type === 'Credit', hint: () => 'Automatic picks a colour that suits the bank.' },
        { k: 'card_style', l: 'Card pattern', t: 'select', opts: () => [['', 'Automatic'], ...(window.TU && window.TU.CARD_STYLES || []).map((x) => [x, x])], show: (v) => v.type === 'Credit' },
        { k: 'last4', l: 'Last 4 digits', t: 'text', ph: '1234', show: (v) => v.type !== 'Cash', hint: () => 'Of the card or account number. Used to match pasted bank SMS to this account.' },
        { k: 'archived', l: 'Hide this account (closed)', t: 'check', wide: true },
      ],
    },
    transactions: {
      title: 'transaction',
      fields: [
        { k: 'date', l: 'Date', t: 'date', req: true, def: () => today() },
        { k: 'type', l: 'Type', t: 'select', opts: () => TX_TYPES.map((x) => [x, x]), def: 'Expense' },
        { k: 'description', l: 'Description', t: 'text', wide: true, req: true, ph: 'Swiggy, salary, rent…', list: () => [...new Set((S.data.transactions || []).map((t) => t.description).filter(Boolean))].slice(0, 300) },
        { k: 'currency', l: 'Currency', t: 'select', opts: () => CURRENCIES.map((c) => [c, c]), def: () => (S.profile && S.profile.currency) || 'INR' },
        { k: 'original_amount', l: (v) => `Amount in ${v.currency}`, t: 'number', show: (v) => v.currency && v.currency !== base() },
        { k: 'fx_rate', l: (v) => `1 ${v.currency} = ? ${base()}`, t: 'number', show: (v) => v.currency && v.currency !== base(), hint: () => 'Filled in with today’s live rate. You can change it.' },
        { k: 'amount', l: (v) => (v.currency && v.currency !== base() ? `Amount in ${base()}` : 'Amount'), t: 'number', req: true, min: 0.01 },
        { k: 'category', l: 'Category', t: 'select', opts: (v) => [['', 'Choose…'], ...catOpts(TX_RULES[v.type] && TX_RULES[v.type].cat)], show: (v) => !!(TX_RULES[v.type] || {}).cat },
        { k: 'from_account_id', l: (v) => (TX_RULES[v.type] || {}).from || 'From', t: 'select', req: true,
          opts: (v) => [['', 'Choose…'], ...acctOpts(v.type === 'Card Bill Payment' ? ['Bank', 'Cash', 'Wallet'] : null)], show: (v) => !!(TX_RULES[v.type] || {}).from },
        { k: 'to_account_id', l: (v) => (TX_RULES[v.type] || {}).to || 'To', t: 'select', req: true,
          opts: (v) => [['', 'Choose…'], ...acctOpts(v.type === 'Card Bill Payment' ? ['Credit'] : null)], show: (v) => !!(TX_RULES[v.type] || {}).to },
        { k: 'tags', l: 'Tags', t: 'text', wide: true, ph: 'trip-goa, office, reimbursable', list: () => allTags(), hint: () => 'Separate tags with commas.' },
        { k: 'splits', l: 'Split across categories', t: 'splits', wide: true, show: (v) => ['Expense', 'Refund'].includes(v.type) },
        { k: 'tax_section', l: 'Tax deduction', t: 'select', opts: () => [['', 'Not tax-deductible'], ...Object.keys(C.TAX_SECTIONS).map((x) => [x, x])], show: (v) => ['Expense', 'Investment', 'Transfer'].includes(v.type) },
        { k: 'attachment_id', l: 'Receipt', t: 'file', wide: true },
        { k: 'notes', l: 'Notes', t: 'textarea', wide: true },
      ],
      onChange: async (v, key, ctx) => {
        if (key === 'description' && !v.category && S.data.rules && S.data.rules.length) {
          const hit = C.applyRules(S.data.rules, v);
          if (hit) { if (hit.category) v.category = hit.category; if (hit.tags && !v.tags) v.tags = hit.tags; if (hit.type) v.type = hit.type; ctx.redraw(); }
        }
        if (key === 'currency' && v.currency !== base()) {
          try { const r = await store.fx(v.currency, base()); v.fx_rate = r ? C.r2(1 / r * 10000) / 10000 : v.fx_rate; } catch (e) { ctx.error(e.message); }
          if (v.original_amount && v.fx_rate) v.amount = C.convert(v.original_amount, v.fx_rate);
          ctx.redraw();
        }
        if ((key === 'original_amount' || key === 'fx_rate') && v.original_amount && v.fx_rate) { v.amount = C.convert(v.original_amount, v.fx_rate); ctx.redraw(); }
      },
      clean: (r) => {
        if (!r.currency || r.currency === base()) { r.currency = null; r.original_amount = null; r.fx_rate = null; } const rule = TX_RULES[r.type] || {}; if (!rule.from) r.from_account_id = null; if (!rule.to) r.to_account_id = null; if (!rule.cat) r.category = r.type === 'Transfer' || r.type === 'Card Bill Payment' ? 'Transfer / Payment' : r.type === 'Investment' ? 'Investment' : null; return r; },
    },
    card_bills: {
      title: 'card bill',
      fields: [
        { k: 'account_id', l: 'Card', t: 'select', req: true, opts: () => [['', 'Choose…'], ...acctOpts(['Credit'])] },
        { k: 'statement_month', l: 'Statement month', t: 'month', req: true, def: () => thisMonth() + '-01' },
        { k: 'statement_amount', l: 'Statement amount', t: 'number', hint: () => 'Leave empty until the statement arrives.' },
        { k: 'minimum_due', l: 'Minimum due', t: 'number' },
        { k: 'due_date', l: 'Due date', t: 'date' },
        { k: 'paid_amount', l: 'Paid so far', t: 'number', def: 0 },
        { k: 'notes', l: 'Notes', t: 'textarea', wide: true },
      ],
    },
    recurring: {
      title: 'EMI or subscription',
      fields: [
        { k: 'name', l: 'Name', t: 'text', req: true, wide: true, ph: 'Phone EMI, Netflix…' },
        { k: 'kind', l: 'Kind', t: 'select', opts: () => [['EMI', 'EMI'], ['Subscription', 'Subscription']], def: 'Subscription' },
        { k: 'amount', l: 'Amount per charge', t: 'number', req: true },
        { k: 'frequency', l: 'Charged', t: 'select', opts: () => FREQS.map((x) => [x, x]), def: 'Monthly' },
        { k: 'debit_day', l: 'Day of month charged', t: 'number', min: 1, max: 31 },
        { k: 'account_id', l: 'Charged to', t: 'select', opts: () => [['', 'Not set'], ...acctOpts()] },
        { k: 'start_date', l: 'Start date', t: 'date' },
        { k: 'end_date', l: 'End date', t: 'date', hint: (v) => (v.kind === 'EMI' ? 'Date of the last EMI.' : 'Leave empty if it keeps renewing.') },
        { k: 'active', l: 'Active', t: 'check', def: true },
        { k: 'auto_log', l: 'Add each charge to transactions automatically', t: 'check', wide: true, def: false,
          hint: (v) => (v.kind === 'EMI' ? 'For EMIs, only turn this on if the principal isn’t already counted in a card or loan balance.' : 'Needs the day of month and the account it’s charged to.') },
        { k: 'notes', l: 'Notes', t: 'textarea', wide: true },
      ],
    },
    investments: {
      title: 'investment',
      fields: [
        { k: 'name', l: 'Name', t: 'text', req: true, wide: true, ph: 'SBI FD, Nifty 50 index fund…' },
        { k: 'type', l: 'Type', t: 'select', opts: () => INV_TYPES.map((x) => [x, x]), def: 'Fixed Deposit' },
        { k: 'platform', l: 'Bank or platform', t: 'text' },
        { k: 'invested', l: 'Amount invested', t: 'number', req: true },
        { k: 'current_value', l: 'Current value', t: 'number', show: (v) => v.type !== 'Fixed Deposit', hint: () => 'Update this when you check the app or statement.' },
        { k: 'interest_rate', l: 'Interest rate (% a year)', t: 'number', scale: 100, show: (v) => ['Fixed Deposit', 'Recurring Deposit', 'PPF', 'EPF', 'Bonds'].includes(v.type) },
        { k: 'monthly_sip', l: 'Monthly SIP', t: 'number', show: (v) => ['Mutual Fund', 'Stocks', 'NPS', 'Recurring Deposit', 'Gold', 'Other'].includes(v.type) },
        { k: 'start_date', l: 'Start date', t: 'date', req: (v) => v.type === 'Fixed Deposit' },
        { k: 'maturity_date', l: 'Maturity date', t: 'date' },
        { k: 'tax_section', l: 'Tax deduction', t: 'select', opts: () => [['', 'Not tax-deductible'], ...Object.keys(C.TAX_SECTIONS).map((x) => [x, x])] },
        { k: 'notes', l: 'Notes', t: 'textarea', wide: true },
      ],
    },
    ledger: {
      title: 'entry',
      fields: [
        { k: 'person', l: 'Person', t: 'text', req: true, list: () => [...new Set((S.data.ledger || []).map((e) => e.person))] },
        { k: 'direction', l: 'You', t: 'select', opts: () => [['Lent', 'Lent money to them'], ['Borrowed', 'Borrowed from them']], def: 'Lent' },
        { k: 'amount', l: 'Amount', t: 'number', req: true },
        { k: 'returned', l: 'Returned so far', t: 'number', def: 0 },
        { k: 'date', l: 'Date', t: 'date', def: () => today() },
        { k: 'due_date', l: 'Expected back by', t: 'date' },
        { k: 'notes', l: 'Notes', t: 'textarea', wide: true },
      ],
    },
    budgets: {
      title: 'budget',
      fields: [
        { k: 'category', l: 'Category', t: 'select', req: true, opts: () => [['', 'Choose…'], ...catOpts('expense')] },
        { k: 'monthly_limit', l: 'Monthly limit', t: 'number', req: true },
        { k: 'rollover', l: 'Carry unused budget (or overspending) into next month', t: 'check', wide: true },
      ],
    },
    goals: {
      title: 'goal',
      fields: [
        { k: 'name', l: 'Goal', t: 'text', req: true, wide: true, ph: 'Emergency fund, Goa trip, house down payment…' },
        { k: 'target', l: 'Target amount', t: 'number', req: true },
        { k: 'target_date', l: 'Target date', t: 'date' },
        { k: 'investment_ids', l: 'Investments that count towards this goal', t: 'multi', wide: true,
          opts: () => (S.data.investments || []).map((i) => [i.id, `${i.name} · ${i.type} · ${money0(C.investmentValue(i, today()))}`]),
          hint: () => ((S.data.investments || []).length ? 'Their current value is added to the goal automatically, so FDs, funds, gold and jewellery all count.' : 'Add FDs, mutual funds, gold or jewellery under Investments, then link them here.') },
        { k: 'saved', l: 'Cash put aside (not invested)', t: 'number', def: 0, hint: () => 'Money kept in a bank, cash or wallet for this goal.' },
        { k: 'account_id', l: 'Cash kept in', t: 'select', opts: () => [['', 'Not set'], ...acctOpts(['Bank', 'Cash', 'Wallet'])] },
        { k: 'notes', l: 'Notes', t: 'textarea', wide: true },
      ],
    },
    rules: {
      title: 'rule',
      fields: [
        { k: 'match_text', l: 'If the description contains', t: 'text', req: true, wide: true, ph: 'swiggy, zomato', hint: () => 'Separate words with commas. Capital letters don’t matter.' },
        { k: 'category', l: 'Set category to', t: 'select', opts: () => [['', 'Don’t change'], ...catOpts()] },
        { k: 'type', l: 'Set type to', t: 'select', opts: () => [['', 'Don’t change'], ...TX_TYPES.map((x) => [x, x])] },
        { k: 'tags', l: 'Add tags', t: 'text', wide: true, ph: 'food, delivery' },
      ],
    },
    categories: {
      title: 'category',
      fields: [
        { k: 'name', l: 'Name', t: 'text', req: true },
        { k: 'kind', l: 'Used for', t: 'select', opts: () => [['expense', 'Spending'], ['income', 'Income']], def: 'expense' },
        { k: 'grp', l: '50/30/20 group', t: 'select', opts: () => [['', 'Automatic'], ['Needs', 'Needs'], ['Wants', 'Wants'], ['Savings', 'Savings']], show: (v) => v.kind === 'expense' },
      ],
    },
  };
  const val = (x, v) => (typeof x === 'function' ? x(v) : x);
  const overdraftMsg = (o) => `${o.name} has only ${money(Math.max(0, o.balance))}, so this would take it below zero. A bank account, cash or wallet can't go negative. Check the amount or choose another account.`;
  const base = () => (S.profile && S.profile.currency) || 'INR';

  // ---------- modal form ----------
  const dlg = $('#dlg');
  function openForm(table, row, opts = {}) {
    const spec = FORMS[table];
    const isNew = !row || !row.id;
    const v = {};
    spec.fields.forEach((f) => { v[f.k] = row && row[f.k] !== undefined ? row[f.k] : val(f.def, v); if (v[f.k] === undefined) v[f.k] = null; });
    if (row) Object.assign(v, row);
    let drawing = false;
    const draw = () => { if (drawing) return; drawing = true; try { drawInner(); } finally { drawing = false; } };
    const drawInner = () => {
      const body = spec.fields.filter((f) => !f.show || f.show(v)).map((f) => {
        const id = 'f_' + f.k, lab = esc(val(f.l, v)), req = val(f.req, v) ? ' required' : '';
        const hint = f.hint ? `<span class="hint">${esc(val(f.hint, v))}</span>` : '';
        const wide = f.wide ? ' wide' : '';
        let cur = v[f.k];
        if (f.scale && cur !== null && cur !== '') cur = C.r2(cur * f.scale * 1000) / 1000;
        if (f.t === 'check') return `<label class="f${wide}" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="${id}" data-k="${f.k}" ${cur ? 'checked' : ''}> ${lab}</label>`;
        if (f.t === 'select') return `<label class="f${wide}">${lab}<select id="${id}" data-k="${f.k}"${req}>${val(f.opts, v).map(([o, t]) => `<option value="${esc(o)}" ${String(o) === String(cur ?? '') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>${hint}</label>`;
        if (f.t === 'textarea') return `<label class="f${wide}">${lab}<textarea id="${id}" data-k="${f.k}" rows="2">${esc(cur)}</textarea>${hint}</label>`;
        if (f.t === 'multi') {
          const sel = String(cur || '').split(',').map((x) => x.trim()).filter(Boolean);
          const opts = val(f.opts, v);
          return `<div class="f wide"><span class="f-label">${lab}</span>${opts.length ? `<div class="multi">${opts.map(([o, t]) => `<label class="chip-check"><input type="checkbox" data-multi="${f.k}" value="${esc(o)}" ${sel.includes(String(o)) ? 'checked' : ''}> <span>${esc(t)}</span></label>`).join('')}</div>` : ''}${hint}</div>`;
        }
        if (f.t === 'splits') {
          const sp = Array.isArray(cur) ? cur : C.parseSplits({ splits: cur });
          const used = sp.reduce((a, x) => a + C.num(x.amount), 0);
          return `<div class="f wide splits"><span class="f-label">${lab}</span>${sp.map((x, i) => `<div class="split-row"><select data-split-cat="${i}" aria-label="Category">${catOpts('expense').map(([o, t]) => `<option ${o === x.category ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
            <input type="number" step="any" inputmode="decimal" data-split-amt="${i}" value="${esc(x.amount)}" aria-label="Amount"><button type="button" class="link" data-split-del="${i}">Remove</button></div>`).join('')}
            <div class="row"><button type="button" class="btn ghost small" data-split-add>${sp.length ? 'Add another part' : 'Split this amount'}</button>${sp.length ? `<span class="hint">${v.amount && used < v.amount ? money(v.amount - used) + ' left goes to ' + esc(v.category || 'the main category') : used > (v.amount || 0) ? '<span class="neg">Parts add up to more than the amount</span>' : 'Fully split'}</span>` : '<span class="hint">For one bill that covers several categories, like groceries and household items.</span>'}</div></div>`;
        }
        if (f.t === 'file') {
          const has = cur && store.fileUrl, img = f.image;
          return `<div class="f wide"><span class="f-label">${lab}</span>${img && has ? `<img class="file-preview" src="${esc(store.fileUrl(cur))}" alt="">` : ''}<div class="row">${has && !img ? `<a href="${esc(store.fileUrl(cur))}" target="_blank" rel="noopener" class="btn ghost small">View receipt</a>` : ''}${has ? `<button type="button" class="link" data-file-del="${f.k}">Remove</button>` : ''}
            ${store.upload ? `<label class="btn ghost small" style="cursor:pointer">${has ? 'Replace' : img ? 'Upload image' : 'Attach photo or PDF'}<input type="file" accept="${img ? 'image/png,image/jpeg,image/webp' : 'image/*,application/pdf'}" data-file-in="${f.k}" hidden></label><span class="hint" data-file-state></span>` : '<span class="hint">Files can be added on the live site.</span>'}</div>${hint}</div>`;
        }
        const type = f.t === 'number' ? 'number" step="any" inputmode="decimal' : f.t;
        const shown = f.t === 'month' && cur ? String(cur).slice(0, 7) : cur;
        const list = f.list ? `<datalist id="dl_${f.k}">${val(f.list, v).map((o) => `<option value="${esc(o)}">`).join('')}</datalist>` : '';
        return `<label class="f${wide}">${lab}<input id="${id}" data-k="${f.k}" type="${type}" value="${esc(shown)}"${req}${f.ph ? ` placeholder="${esc(f.ph)}"` : ''}${f.min !== undefined ? ` min="${f.min}"` : ''}${f.max !== undefined ? ` max="${f.max}"` : ''}${f.list ? ` list="dl_${f.k}" autocomplete="off"` : ''}>${list}${hint}</label>`;
      }).join('');
      dlg.innerHTML = `<form method="dialog" novalidate>
        <div class="modal-head"><h2>${opts.heading || (isNew ? 'Add ' : 'Edit ') + spec.title}</h2><button type="button" class="x" aria-label="Close" data-close>×</button></div>
        <div class="modal-body"><div class="form-grid">${body}</div><p class="hint err-line neg" aria-live="polite"></p></div>
        <div class="modal-foot"><div>${!isNew && !opts.noDelete ? '<button type="button" class="btn ghost" data-del>Delete</button>' : ''}</div>
        <div class="row"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn" type="submit">${isNew ? 'Add ' + spec.title : 'Save changes'}</button></div></div></form>`;
      const ctx = { redraw: () => { const a = document.activeElement && document.activeElement.id; draw(); const el = a && $('#' + a, dlg); if (el) el.focus(); }, error: (m) => { const e = $('.err-line', dlg); if (e) e.textContent = m; } };
      $$('[data-k]', dlg).forEach((inp) => inp.addEventListener('input', () => read(inp)));
      $$('[data-k]', dlg).forEach((inp) => inp.addEventListener('change', async () => {
        if (drawing || !inp.isConnected) return;
        $$('[data-k]', dlg).forEach(read); readSplits();
        const f = spec.fields.find((x) => x.k === inp.dataset.k);
        if (spec.onChange) await spec.onChange(v, f.k, ctx);
        if (spec.fields.some((x) => x.show || typeof x.l === 'function' || typeof x.opts === 'function' || x.t === 'splits') && (['select', 'check'].includes(f.t) || f.k === 'amount')) ctx.redraw();
      }));
      const readMulti = () => { const ks = [...new Set($$('[data-multi]', dlg).map((x) => x.dataset.multi))]; ks.forEach((k) => { v[k] = $$(`[data-multi="${k}"]`, dlg).filter((x) => x.checked).map((x) => x.value).join(',') || null; }); };
      $$('[data-multi]', dlg).forEach((x) => x.addEventListener('change', readMulti));
      const readSplits = () => { readMulti(); if (!$('.splits', dlg)) return; v.splits = $$('[data-split-cat]', dlg).map((sel) => ({ category: sel.value, amount: C.num($(`[data-split-amt="${sel.dataset.splitCat}"]`, dlg).value) })); };
      $$('[data-split-cat],[data-split-amt]', dlg).forEach((el) => el.addEventListener('change', () => { if (drawing || !el.isConnected) return; $$('[data-k]', dlg).forEach(read); readSplits(); ctx.redraw(); }));
      $$('[data-split-del]', dlg).forEach((b) => b.addEventListener('click', () => { $$('[data-k]', dlg).forEach(read); readSplits(); v.splits.splice(+b.dataset.splitDel, 1); draw(); }));
      const addSplit = $('[data-split-add]', dlg);
      if (addSplit) addSplit.addEventListener('click', () => {
        $$('[data-k]', dlg).forEach(read); readSplits(); v.splits = v.splits || [];
        const used = v.splits.reduce((a, x) => a + C.num(x.amount), 0);
        v.splits.push({ category: (catOpts('expense').find(([c]) => c !== v.category) || [''])[0], amount: v.amount ? C.r2(Math.max(0, v.amount - used) / (v.splits.length ? 1 : 2)) : 0 });
        if (v.splits.length === 1) v.splits.unshift({ category: v.category || catOpts('expense')[0][0], amount: C.r2(C.num(v.amount) - v.splits[0].amount) });
        draw();
      });
      $$('[data-file-in]', dlg).forEach((fileIn) => fileIn.addEventListener('change', async () => {
        const file = fileIn.files[0]; if (!file) return;
        const k = fileIn.dataset.fileIn;
        const st = $('[data-file-state]', dlg); st.textContent = 'Uploading…';
        try { $$('[data-k]', dlg).forEach(read); readSplits(); const r = await store.upload(file); v[k] = r.id; draw(); toast(k === 'card_image' ? 'Card design added' : k === 'bank_logo' ? 'Bank logo added' : 'Receipt attached'); } catch (e) { st.textContent = ''; ctx.error(e.message); }
      }));
      $$('[data-file-del]', dlg).forEach((fileDel) => fileDel.addEventListener('click', () => { $$('[data-k]', dlg).forEach(read); readSplits(); v[fileDel.dataset.fileDel] = null; draw(); }));
      $$('[data-close]', dlg).forEach((b) => b.addEventListener('click', () => dlg.close()));
      const del = $('[data-del]', dlg);
      if (del) del.addEventListener('click', async () => {
        if (del.dataset.armed !== '1') { del.dataset.armed = '1'; del.textContent = 'Delete for good?'; del.classList.add('danger'); return; }
        try { await store.remove(table, row.id); dlg.close(); toast('Deleted'); await reload(); } catch (e) { fail(e); }
      });
      $('form', dlg).addEventListener('submit', async (ev) => {
        ev.preventDefault();
        $$('[data-k]', dlg).forEach(read); readSplits();
        if (Array.isArray(v.splits)) { v.splits = v.splits.filter((x) => x.category && C.num(x.amount) > 0); if (!v.splits.length) v.splits = null;
          else if (v.splits.reduce((a, x) => a + C.num(x.amount), 0) > C.num(v.amount) + 0.004) { $('.err-line', dlg).textContent = 'The split parts add up to more than the amount.'; return; } }
        const visible = spec.fields.filter((f) => !f.show || f.show(v));
        const missing = visible.filter((f) => val(f.req, v) && (v[f.k] === null || v[f.k] === ''));
        if (missing.length) { $('.err-line', dlg).textContent = 'Fill in: ' + missing.map((f) => val(f.l, v)).join(', ') + '.'; $('#f_' + missing[0].k, dlg).focus(); return; }
        if (table === 'transactions' && v.type === 'Transfer' && v.from_account_id === v.to_account_id) { $('.err-line', dlg).textContent = 'Choose two different accounts for a transfer.'; return; }
        const out = {};
        spec.fields.forEach((f) => { out[f.k] = f.show && !f.show(v) ? (f.t === 'check' ? false : null) : v[f.k]; });
        if (spec.clean) spec.clean(out);
        if (opts.beforeSave) opts.beforeSave(out);
        if (table === 'transactions') {
          const bad = C.overdrafts(S.data.accounts, S.data.transactions, [out], isNew ? [] : [row.id]);
          if (bad.length) { $('.err-line', dlg).textContent = overdraftMsg(bad[0]); return; }
        }
        const btn = $('button[type=submit]', dlg); btn.disabled = true;
        try {
          if (isNew) await store.insert(table, out); else await store.update(table, row.id, out);
          dlg.close(); toast(isNew ? `Added ${spec.title}` : 'Saved');
          if (opts.after) await opts.after(out);
          await reload();
        } catch (e) { btn.disabled = false; fail(e); }
      });
    };
    const read = (inp) => {
      const f = spec.fields.find((x) => x.k === inp.dataset.k);
      if (!f) return;
      let x;
      if (f.t === 'check') x = inp.checked;
      else if (f.t === 'number') x = inp.value === '' ? null : (f.scale ? +inp.value / f.scale : +inp.value);
      else if (f.t === 'month') x = inp.value ? inp.value + '-01' : null;
      else x = inp.value === '' ? null : inp.value;
      v[f.k] = x;
    };
    draw();
    dlg.showModal();
    const first = $('input:not([type=checkbox]),select', dlg); if (first) first.focus();
  }

  // ---------- data ----------
  async function reload() {
    S.data = await store.loadAll();
    render();
  }
  // Once per sign-in: add due EMIs/subscriptions marked automatic, and save this month's net worth for the timeline.
  async function afterLoad() {
    try {
      if (store.autolog) { const r = await store.autolog(); if (r && r.added) { S.data = await store.loadAll(); toast(`${r.added} EMI/subscription ${r.added === 1 ? 'entry' : 'entries'} added automatically`); } }
      if (store.snapshot && bookRole() === 'owner' && (S.data.accounts || []).length) {
        const s = C.summary(S.data, today());
        await store.snapshot({ month: thisMonth(), assets: s.assets, obligations: s.obligations, net_worth: s.netWorth, liquid: s.liquid, invested: s.invested });
        const snaps = S.data.snapshots || (S.data.snapshots = []);
        const cur = snaps.find((x) => x.month === thisMonth());
        const row = { month: thisMonth(), assets: s.assets, obligations: s.obligations, net_worth: s.netWorth, liquid: s.liquid, invested: s.invested };
        if (cur) Object.assign(cur, row); else snaps.push(row);
      }
    } catch (e) { console.warn(e); }
  }
  const bookRole = () => (S.data && S.data._book && S.data._book.role) || 'owner';

  // ---------- routing ----------
  const NAV = [
    ['dashboard', 'Overview'], ['transactions', 'Transactions'], ['accounts', 'Accounts & cards'], ['bills', 'Card bills'],
    ['recurring', 'EMIs & subscriptions'], ['debt', 'Debt & loans'], ['budget', 'Budget'], ['goals', 'Goals'], ['planner', 'AI planner'], ['investments', 'Investments'],
    ['people', 'Lent & borrowed'], ['analytics', 'Analysis'], ['planning', 'Planning & tax'], ['settings', 'Settings'],
  ];
  const MOBILE_NAV = [['dashboard', 'Overview'], ['transactions', 'Entries'], ['accounts', 'Accounts'], ['budget', 'Budget'], ['analytics', 'Analysis'], ['more', 'More']];
  function parseRoute() {
    const h = location.hash.replace(/^#\/?/, '');
    const [r, q] = h.split('?');
    S.route = NAV.some((n) => n[0] === r) || ['more', 'reset'].includes(r) ? r : 'dashboard';
    S.params = Object.fromEntries(new URLSearchParams(q || ''));
  }
  window.addEventListener('hashchange', () => { parseRoute(); if (S.session || S.route === 'reset') render(); });

  // ---------- shell ----------
  function shell(content) {
    const sum = C.summary(S.data, today());
    const due = C.upcoming(S.data, today(), 7).filter((u) => u.kind === 'Card bill').length;
    const name = (S.profile && S.profile.full_name) || (S.session.user && S.session.user.email) || '';
    $('#app').innerHTML = `<div class="shell">
      <aside class="side" aria-label="Main">
        <div class="brand">${MARK}</div>
        <nav class="nav">${NAV.map(([k, t]) => `<a href="#/${k}" class="${S.route === k ? 'on' : ''}" ${S.route === k ? 'aria-current="page"' : ''}>${t}${k === 'bills' && due ? `<span class="badge" title="Card bills due in 7 days">${due}</span>` : ''}</a>`).join('')}</nav>
        <div class="side-foot">${esc(name)}<br>${store.mode === 'demo' ? 'Demo mode, saved in this browser<br>' : ''}<button data-signout>Sign out</button></div>
      </aside>
      <main class="main" id="main">${content}</main>
      <button class="fab" data-fab aria-label="Quick add a transaction" title="Quick add (N)">+</button>
      <nav class="mobile-bar" aria-label="Main">${MOBILE_NAV.map(([k, t]) => `<a href="#/${k}" class="${S.route === k ? 'on' : ''}">${t}</a>`).join('')}</nav>
    </div>`;
    $('[data-signout]').addEventListener('click', async () => { await store.signOut(); });
    $('[data-fab]').addEventListener('click', () => (window.TU.quickAdd ? window.TU.quickAdd() : openForm('transactions', null)));
    void sum;
  }
  const head = (title, sub, actions = '') => `<div class="page-head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="row">${actions}</div></div>`;
  const addTxBtn = '<button class="btn" data-add-tx>Add transaction <span class="kbd" style="border-color:rgba(0,0,0,.25);color:inherit">N</span></button>';
  function wireCommon() {
    $$('[data-add-tx]').forEach((b) => b.addEventListener('click', () => (window.TU.quickAdd ? window.TU.quickAdd(b.dataset.addTx || 'Expense') : openForm('transactions', null))));
    $$('[data-add]').forEach((b) => b.addEventListener('click', () => openForm(b.dataset.add, null)));
    $$('[data-edit]').forEach((r) => r.addEventListener('click', (e) => {
      if (e.target.closest('button,a') && !e.target.closest('[data-edit]').isSameNode(e.target.closest('button,a'))) return;
      const [t, id] = r.dataset.edit.split(':');
      const row = (S.data[t] || []).find((x) => x.id === id);
      if (row) openForm(t, row);
    }));
    $$('[data-edit]').forEach((r) => { if (r.tagName === 'TR') { r.tabIndex = 0; r.addEventListener('keydown', (e) => { if (e.key === 'Enter') r.click(); }); } });
  }
  function destroyCharts() { S.charts.forEach((c) => c.destroy()); S.charts = []; }
  const empty = (msg, btnLabel, table) => `<div class="empty"><p>${msg}</p>${btnLabel ? `<button class="btn" data-add="${table}">${btnLabel}</button>` : ''}</div>`;

  // Re-entrancy guard: replacing the page can fire blur/change on the input being removed.
  function render() {
    if (S.rendering) return;
    S.rendering = true;
    try { renderInner(); } finally { S.rendering = false; }
  }
  function renderInner() {
    destroyCharts();
    if (S.route === 'reset' && (S.params.token || S.session)) return renderReset();
    if (!S.session) return renderAuth();
    const views = { dashboard: vDashboard, transactions: vTransactions, accounts: vAccounts, bills: vBills, recurring: vRecurring, investments: vInvestments,
      people: vPeople, budget: vBudget, analytics: vAnalytics, settings: vSettings, more: vMore };
    shell('');
    const X = window.TU || {};
    try {
      const fn = (X.views && X.views[S.route]) || views[S.route] || vDashboard;
      fn();
      if (X.after && X.after[S.route]) X.after[S.route]();
    } catch (e) { fail(e); }
    wireCommon();
    document.title = `${(NAV.find((n) => n[0] === S.route) || ['', 'Overview'])[1]} · ${APP}`;
  }
  const main = (h) => { $('#main').innerHTML = topbar() + h; wireTopbar(); };
  // Top bar: which book you're looking at, privacy mode and lock.
  function topbar() {
    const books = S.books && S.books.shared && S.books.shared.length ? S.books : null;
    const role = bookRole();
    return `<div class="topbar">${books ? `<label class="book-switch"><span class="hint">Book</span><select data-book aria-label="Whose finances to show"><option value="">${esc(books.own.name)} (you)</option>${books.shared.map((b) => `<option value="${esc(b.owner_id)}" ${S.book === b.owner_id ? 'selected' : ''}>${esc(b.full_name || b.email)}${b.role === 'viewer' ? ' (view only)' : ''}</option>`).join('')}</select></label>` : ''}
      ${role !== 'owner' ? `<span class="tag ${role === 'viewer' ? 'amber' : 'green'}">${role === 'viewer' ? 'View only' : 'Shared with you'}</span>` : ''}
      <span style="flex:1"></span>
      <button class="icon-btn" data-privacy aria-pressed="${document.body.classList.contains('privacy')}" title="Hide amounts (privacy mode)">${document.body.classList.contains('privacy') ? 'Show amounts' : 'Hide amounts'}</button>
      ${window.TU && window.TU.lock && window.TU.lock.enabled() ? '<button class="icon-btn" data-lock title="Lock Tally Up">Lock</button>' : ''}</div>`;
  }
  function wireTopbar() {
    const p = $('[data-privacy]'); if (p) p.addEventListener('click', () => { const on = !document.body.classList.contains('privacy'); document.body.classList.toggle('privacy', on); try { localStorage.setItem('tu-privacy', on ? '1' : ''); } catch (e) { /* */ } render(); });
    const l = $('[data-lock]'); if (l) l.addEventListener('click', () => window.TU.lock.lockNow());
    const b = $('[data-book]'); if (b) b.addEventListener('change', async () => { S.book = b.value || null; try { sessionStorage.setItem('tu-book', S.book || ''); } catch (e) { /* */ } store.setBook && store.setBook(S.book); S.data = await store.loadAll(); location.hash = '#/dashboard'; render(); });
  }

  // ---------- overview ----------
  function vDashboard() {
    const s = C.summary(S.data, today());
    const f = C.monthFlows(S.data.transactions, thisMonth());
    const up = C.upcoming(S.data, today(), 30);
    const total = s.assets + s.obligations || 1;
    const haveW = (s.assets / total) * 100;
    const accts = live();
    if (!accts.length) {
      return main(head('Overview', 'Start by adding the accounts you use: bank accounts, cards, cash and wallets.') +
        empty('Add your first account. Then record transactions against it and everything here fills in.', 'Add account', 'accounts') +
        (store.mode === 'demo' ? '<p class="muted" style="margin-top:14px">Want to look around first? <button class="link" data-sample>Load sample data</button></p>' : ''), wireSample());
    }
    const list = (rows) => `<details><summary>Breakdown</summary><ul class="mini">${rows.map(([a, b]) => `<li><span>${esc(a)}</span><span class="num">${money(b)}</span></li>`).join('') || '<li>Nothing yet</li>'}</ul></details>`;
    const liquidRows = accts.filter((a) => a.type !== 'Credit').map((a) => [a.name, s.balances[a.id]]).filter((r) => r[1]);
    const invRows = (S.data.investments || []).map((i) => [i.name, C.investmentValue(i, today())]);
    const obRows = [...accts.filter((a) => a.type === 'Credit').map((a) => [a.name, s.balances[a.id]]).filter((r) => r[1]), ...s.people.filter((p) => p.net < 0).map((p) => [p.person + ' (owed)', -p.net])];
    const groups = {};
    accts.filter((a) => a.type === 'Credit').forEach((a) => { const c = s.credit.cards[a.id]; const g = c.shared ? c.group : a.name; (groups[g] = groups[g] || { name: g, cards: [], ...c }).cards.push(a.name); });
    const budgets = C.budgetView(S.data.budgets || [], S.data.transactions, thisMonth()).filter((b) => b.monthly_limit > 0 || b.spent > 0).sort((a, b) => b.spent - a.spent).slice(0, 5);

    main(head(`${greeting()}, ${esc(firstName())}`, `Here is where your money stands on ${fdate(today())}.`, addTxBtn) + `
      <section class="beam" aria-label="Balance sheet">${guilloche()}
        <div class="beam-top"><div><div class="beam-eyebrow">Net worth</div><div class="beam-net ${s.netWorth < 0 ? 'neg' : ''}">${money0(s.netWorth)}</div>
          <div class="beam-sub">What you have minus what you owe</div></div>
          <div class="beam-side">Liquidity gap<b class="${s.liquidityGap < 0 ? 'neg' : 'pos'}">${money0(s.liquidityGap)}</b>Cash in hand minus everything owed now</div></div>
        <div class="beam-bar" role="img" aria-label="Assets ${money0(s.assets)} against obligations ${money0(s.obligations)}"><div class="have" style="width:${haveW}%"></div><div class="owe" style="width:${100 - haveW}%"></div></div>
        <div class="beam-legend"><span>You have <b class="pos">${money0(s.assets)}</b></span><span>You owe <b class="neg">${money0(s.obligations)}</b></span></div>
        <div class="figs">
          <div class="fig"><div class="fig-label">Liquid reserves</div><div class="fig-value">${money0(s.liquid)}</div><div class="fig-note">Bank, cash and wallets</div>${list(liquidRows)}</div>
          <div class="fig"><div class="fig-label">Invested</div><div class="fig-value">${money0(s.invested)}</div><div class="fig-note">Current value</div>${list(invRows)}</div>
          <div class="fig"><div class="fig-label">Owed to you</div><div class="fig-value">${money0(s.receivable)}</div><div class="fig-note">Money people owe you</div>${list(s.people.filter((p) => p.net > 0).map((p) => [p.person, p.net]))}</div>
          <div class="fig"><div class="fig-label">Total obligations</div><div class="fig-value neg">${money0(s.obligations)}</div><div class="fig-note">Cards ${money0(s.cardOutstanding)} · people ${money0(s.payable)}</div>${list(obRows)}</div>
          <div class="fig"><div class="fig-label">Monthly commitments</div><div class="fig-value">${money0(s.monthlyCommitments)}</div><div class="fig-note">Monthly EMIs and subscriptions</div></div>
        </div>
      </section>
      <div class="grid-2">
        <section class="panel"><div class="panel-head"><h2>${fmonth(thisMonth())}</h2><a href="#/analytics" class="muted">Full analysis</a></div>
          <table class="ledger"><tbody>
            <tr><td>Income</td><td class="amt pos">${money(f.income)}</td></tr>
            <tr><td>Spent <span class="sub">Expenses minus refunds</span></td><td class="amt">${money(f.expense)}</td></tr>
          </tbody><tfoot><tr><td>Saved</td><td class="amt ${f.saved < 0 ? 'neg' : ''}">${money(f.saved)}</td></tr></tfoot></table>
          ${budgets.length ? `<h3 style="margin:18px 0 6px">Budget</h3><div class="lines">${budgets.map(budgetLine).join('')}</div>` : ''}
        </section>
        <section class="panel"><div class="panel-head"><h2>Due in the next 30 days</h2><span class="muted">${money(up.reduce((a, b) => a + (b.amount || 0), 0))}</span></div>
          ${up.length ? `<table class="ledger"><tbody>${up.map((u) => `<tr><td>${esc(u.name)}<span class="sub">${esc(u.kind)}</span></td><td style="white-space:nowrap">${u.overdue ? '<span class="tag red">Overdue</span>' : fdate(u.date)}</td><td class="amt">${money(u.amount)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Nothing due. Add card bills and EMIs to see them here.</p>'}
        </section>
      </div>
      <div class="grid-2" style="margin-top:22px">
        <section class="panel"><div class="panel-head"><h2>Credit lines</h2><span class="muted">${s.credit.totalLimit ? `${pct(s.credit.overallUtilisation)} of ${money0(s.credit.totalLimit)} used` : ''}</span></div>
          ${Object.values(groups).length ? `<div class="lines">${Object.values(groups).map((g) => `<div class="line"><div><b>${esc(g.name)}</b>${g.shared ? `<span class="sub muted" style="display:block;font-size:12px">${esc(g.cards.join(' + '))}</span>` : ''}</div>
            <div class="num" style="text-align:right">${g.available === null ? money(g.groupUsed) + ' owed' : money(g.available) + ' free'}<span class="sub muted" style="display:block;font-size:12px">${g.limit ? `${money(g.groupUsed)} of ${money0(g.limit)}` : 'No limit set'}</span></div>
            ${g.limit ? meter(g.utilisation, 0.3, 0.7) : ''}</div>`).join('')}</div>` : '<p class="muted">No credit cards yet.</p>'}
        </section>
        <section class="panel"><div class="panel-head"><h2>People</h2><a href="#/people" class="muted">All entries</a></div>
          ${s.people.length ? `<table class="ledger"><tbody>${s.people.filter((p) => p.net !== 0).map((p) => `<tr><td>${esc(p.person)}<span class="sub">${p.net > 0 ? 'Owes you' : 'You owe'}</span></td><td>${p.status === 'Overdue' ? '<span class="tag red">Overdue</span>' : ''}</td><td class="amt">${signed(p.net)}</td></tr>`).join('') || '<tr><td class="muted">All settled</td></tr>'}</tbody></table>` : '<p class="muted">No money lent or borrowed.</p>'}
        </section>
      </div>`);
  }
  const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
  const firstName = () => (((S.profile && S.profile.full_name) || '').split(' ')[0]) || 'there';
  const meter = (u, warn, over) => `<div class="meter ${u > over ? 'over' : u > warn ? 'warn' : ''}" role="meter" aria-valuenow="${Math.round((u || 0) * 100)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${Math.min(100, Math.max(0, (u || 0) * 100))}%"></i></div>`;
  const budgetLine = (b) => `<div class="line"><div>${esc(b.category)}</div><div class="num" style="text-align:right">${money(b.spent)}<span class="muted"> / ${b.monthly_limit ? money0(b.monthly_limit) : 'no limit'}</span></div>${b.monthly_limit ? meter(b.used, 0.8, 1) : ''}</div>`;
  function wireSample() { setTimeout(() => { const b = $('[data-sample]'); if (b) b.addEventListener('click', async () => { await store.loadSample(window.SAMPLE_DATA()); toast('Sample data loaded'); reload(); }); }, 0); }

  // ---------- transactions ----------
  function vTransactions() {
    const F = S.txFilter;
    if (S.params.account) F.account = S.params.account;
    const all = (S.data.transactions || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created_at || '').localeCompare(a.created_at || ''));
    const months = [...new Set(all.map((t) => (t.date || '').slice(0, 7)))].filter(Boolean);
    const q = (F.q || '').toLowerCase();
    const rows = all.filter((t) => (!F.month || (t.date || '').startsWith(F.month)) && (!F.type || t.type === F.type) && (!F.cat || t.category === F.cat) &&
      (!F.account || t.from_account_id === F.account || t.to_account_id === F.account) &&
      (!F.tag || String(t.tags || '').split(',').map((x) => x.trim()).includes(F.tag)) &&
      (!q || [t.description, t.notes, t.category, t.tags, acctName(t.from_account_id), acctName(t.to_account_id), t.amount].join(' ').toLowerCase().includes(q)));
    const out = rows.filter((t) => t.type === 'Expense').reduce((s, t) => s + +t.amount, 0) - rows.filter((t) => t.type === 'Refund').reduce((s, t) => s + +t.amount, 0);
    const inc = rows.filter((t) => t.type === 'Income').reduce((s, t) => s + +t.amount, 0);
    const sel = (k, opts, label) => `<select data-f="${k}" aria-label="${label}"><option value="">${label}</option>${opts.map(([v, t]) => `<option value="${esc(v)}" ${F[k] === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    const shownRows = rows.slice(0, 500);
    main(head('Transactions', `${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}${rows.length !== all.length ? ` of ${all.length}` : ''}. Click a row to edit it.`,
      `<button class="btn ghost" data-import-menu>Import</button><button class="btn ghost" data-export>Export CSV</button>${addTxBtn}`) + `
      <div class="filters">
        <input type="search" data-f="q" placeholder="Search description, notes, amount" value="${esc(F.q || '')}" aria-label="Search" style="min-width:240px">
        ${sel('month', months.map((m) => [m, fmonth(m)]), 'All months')}${sel('type', TX_TYPES.map((x) => [x, x]), 'All types')}
        ${sel('cat', catOpts(), 'All categories')}${allTags().length ? sel('tag', allTags().map((x) => [x, '#' + x]), 'All tags') : ''}${sel('account', acctOpts().concat((S.data.accounts || []).filter((a) => a.archived).map((a) => [a.id, a.name + ' (hidden)'])), 'All accounts')}
        ${Object.values(F).some(Boolean) ? '<button class="link" data-clear>Clear filters</button>' : ''}
      </div>
      ${all.length ? `<div class="panel" style="padding:4px 8px"><div class="table-wrap"><table class="ledger">
        <thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Account</th><th class="amt">Amount</th></tr></thead>
        <tbody>${shownRows.map((t) => {
          const isIn = ['Income', 'Refund'].includes(t.type);
          const fa = acctName(t.from_account_id), ta = acctName(t.to_account_id);
          const acc = fa && ta ? `${esc(fa)} → ${esc(ta)}` : esc(fa || ta) || '<span class="muted">—</span>';
          const sp = C.parseSplits(t);
          const extras = [t.tags ? String(t.tags).split(',').map((x) => x.trim()).filter(Boolean).map((x) => `<span class="tag">#${esc(x)}</span>`).join(' ') : '',
            sp.length ? `<span class="tag">Split ${sp.length + (C.num(t.amount) - sp.reduce((a, x) => a + C.num(x.amount), 0) > 0.004 ? 1 : 0)} ways</span>` : '',
            t.tax_section ? `<span class="tag green">${esc(t.tax_section)}</span>` : '', t.attachment_id && store.fileUrl ? `<a class="tag amber" href="${esc(store.fileUrl(t.attachment_id))}" target="_blank" rel="noopener">Receipt</a>` : '',
            t.currency && t.original_amount ? `<span class="tag">${esc(t.currency)} ${esc(t.original_amount)}</span>` : '', t.recurring_id ? '<span class="tag">Auto</span>' : ''].filter(Boolean).join(' ');
          return `<tr class="clickable" data-edit="transactions:${t.id}"><td style="white-space:nowrap">${fdate(t.date)}</td><td>${esc(t.description)}${t.notes ? `<span class="sub">${esc(t.notes)}</span>` : ''}${extras ? `<span class="sub tags">${extras}</span>` : ''}</td>
            <td>${t.type === 'Expense' ? esc(t.category || '') : `<span class="tag ${isIn ? 'green' : ''}">${esc(t.type)}</span> ${t.type === 'Refund' || t.type === 'Income' ? esc(t.category || '') : ''}`}</td><td>${acc}</td>
            <td class="amt ${isIn ? 'pos' : ''}">${isIn ? '+' : ''}${money(t.amount)}</td></tr>`;
        }).join('')}</tbody>
        <tfoot><tr><td colspan="4">Spent ${money(out)} · Income ${money(inc)}</td><td class="amt">${money(inc - out)}</td></tr></tfoot></table></div>
        ${rows.length > 500 ? '<p class="hint" style="padding:8px">Showing the latest 500. Use the filters to narrow down.</p>' : ''}</div>` : empty('No transactions yet. Every rupee in or out goes here: spending, income, transfers and card bill payments.', 'Add transaction', 'transactions')}
      <input type="file" accept=".csv,text/csv" id="csvfile" hidden>`);
    $$('[data-f]').forEach((el) => el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', () => {
      F[el.dataset.f] = el.value;
      if (el.dataset.f === 'account' && S.params.account) { history.replaceState(null, '', '#/transactions'); S.params = {}; }
      const pos = el.selectionStart; render(); const again = $(`[data-f="${el.dataset.f}"]`); if (again) { again.focus(); if (again.setSelectionRange && pos !== null) try { again.setSelectionRange(pos, pos); } catch (e) { /* */ } }
    }));
    const clear = $('[data-clear]'); if (clear) clear.addEventListener('click', () => { S.txFilter = {}; history.replaceState(null, '', '#/transactions'); S.params = {}; render(); });
    $('[data-export]').addEventListener('click', () => downloadCSV(rows));
    $('[data-import-menu]').addEventListener('click', () => (window.TU && window.TU.openImport ? window.TU.openImport() : $('#csvfile').click()));
    $('#csvfile').addEventListener('change', (e) => importCSV(e.target.files[0]));
  }
  const csvCell = (v) => { const s = String(v === null || v === undefined ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
  function downloadCSV(rows) {
    const cols = ['date', 'description', 'type', 'category', 'from_account', 'to_account', 'amount', 'notes'];
    const lines = [cols.join(',')].concat(rows.map((t) => [t.date, t.description, t.type, t.category, acctName(t.from_account_id), acctName(t.to_account_id), t.amount, t.notes].map(csvCell).join(',')));
    download(`transactions-${today()}.csv`, lines.join('\n'), 'text/csv');
  }
  function parseCSV(text) {
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true; else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((c) => c.trim()));
  }
  async function importCSV(file) {
    if (!file) return;
    try {
      const rows = parseCSV(await file.text());
      const hdr = rows.shift().map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
      const ix = (k) => hdr.indexOf(k);
      if (ix('date') < 0 || ix('amount') < 0) throw new Error('The CSV needs at least "date" and "amount" columns. Export a CSV first to see the format.');
      const byName = {}; (S.data.accounts || []).forEach((a) => (byName[a.name.toLowerCase()] = a.id));
      const parseDate = (s) => { s = (s || '').trim(); let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`; m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/); if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; } return null; };
      let ok = 0, skipped = 0;
      for (const r of rows) {
        const g = (k) => (ix(k) >= 0 ? (r[ix(k)] || '').trim() : '');
        const amt = Math.abs(parseFloat(g('amount').replace(/[₹,\s]/g, '')));
        const date = parseDate(g('date'));
        if (!date || !amt) { skipped++; continue; }
        const type = TX_TYPES.find((t) => t.toLowerCase() === g('type').toLowerCase()) || 'Expense';
        const row = { date, description: g('description') || 'Imported', type, category: g('category') || null, amount: amt, notes: g('notes') || null,
          from_account_id: byName[g('from_account').toLowerCase()] || null, to_account_id: byName[g('to_account').toLowerCase()] || null };
        await store.insert('transactions', FORMS.transactions.clean(row)); ok++;
      }
      toast(`Imported ${ok} transactions${skipped ? `, skipped ${skipped} rows without a date or amount` : ''}`);
      reload();
    } catch (e) { fail(e); }
  }

  // ---------- accounts ----------
  function vAccounts() {
    const s = C.summary(S.data, today());
    const all = (S.data.accounts || []).slice().sort((a, b) => (a.archived - b.archived) || (a.sort || 0) - (b.sort || 0));
    const txCount = {}; (S.data.transactions || []).forEach((t) => { [t.from_account_id, t.to_account_id].forEach((id) => { if (id) txCount[id] = (txCount[id] || 0) + 1; }); });
    const section = (types, title, credit) => {
      const list = all.filter((a) => types.includes(a.type));
      if (!list.length) return '';
      const tot = list.filter((a) => !a.archived).reduce((x, a) => x + s.balances[a.id], 0);
      return `<section class="panel" style="margin-bottom:22px"><div class="panel-head"><h2>${title}</h2><span class="num ${credit && tot > 0 ? 'neg' : ''}">${money(tot)}${credit ? ' owed' : ''}</span></div>
        <div class="table-wrap"><table class="ledger"><thead><tr><th>Account</th>${credit ? '<th class="amt">Owed</th><th class="amt">Limit</th><th class="amt">Available</th><th>Used</th><th>Bill cycle</th>' : '<th class="amt">Balance</th>'}<th></th></tr></thead><tbody>
        ${list.map((a) => { const c = s.credit.cards[a.id];
          return `<tr class="clickable" data-edit="accounts:${a.id}"><td><b>${esc(a.name)}</b>${a.archived ? ' <span class="tag">Hidden</span>' : ''}${c && c.shared ? `<span class="sub">Shares limit: ${esc(c.group)}</span>` : ''}</td>
          ${credit ? `<td class="amt ${s.balances[a.id] > 0 ? 'neg' : ''}">${money(s.balances[a.id])}</td><td class="amt">${c && c.limit ? money0(c.limit) : '—'}</td><td class="amt">${c && c.available !== null ? money(c.available) : '—'}</td>
            <td style="min-width:110px">${c && c.limit ? `${pct(c.utilisation)}${meter(c.utilisation, 0.3, 0.7)}` : '—'}</td><td>${a.statement_day ? `Statement ${a.statement_day}, due ${a.due_day || '—'}` : '<span class="muted">—</span>'}</td>`
            : `<td class="amt ${s.balances[a.id] < 0 ? 'neg' : ''}">${money(s.balances[a.id])}${s.balances[a.id] < -0.004 ? '<span class="sub neg">Can’t be below zero. An entry is probably on the wrong account.</span>' : ''}</td>`}
          <td style="text-align:right"><a href="#/transactions?account=${a.id}" class="muted">${txCount[a.id] || 0} entries</a></td></tr>`; }).join('')}
        </tbody></table></div></section>`;
    };
    main(head('Accounts & cards', 'Balances are worked out from the opening balance plus every transaction. Click an account to edit it.', '<button class="btn" data-add="accounts">Add account</button>') +
      (all.length ? section(['Bank'], 'Bank accounts') + section(['Cash', 'Wallet'], 'Cash & wallets') + section(['Credit'], 'Credit cards & pay-later', true)
        : empty('No accounts yet. Add your bank accounts, credit cards, cash and wallets.', 'Add account', 'accounts')));
  }

  // ---------- card bills ----------
  function vBills() {
    const bills = (S.data.card_bills || []).slice().sort((a, b) => (b.due_date || b.statement_month || '').localeCompare(a.due_date || a.statement_month || ''));
    const views = bills.map((b) => ({ b, v: C.billView(b, today()) }));
    const open = views.filter((x) => ['Due', 'Overdue', 'Minimum paid'].includes(x.v.status));
    const waiting = views.filter((x) => x.v.status === 'Add statement').length;
    const tag = (st) => `<span class="tag ${st === 'Paid' ? 'green' : st === 'Overdue' ? 'red' : st === 'Due' || st === 'Minimum paid' ? 'amber' : ''}">${st}</span>`;
    main(head('Card bills', `${open.length ? `${open.length} to pay, ${money(open.reduce((s, x) => s + (x.v.pending || 0), 0))} in all` : 'Nothing to pay right now'}.${waiting ? ` ${waiting} waiting for the statement amount.` : ''}`, '<button class="btn" data-add="card_bills">Add statement</button>') +
      (bills.length ? `<div class="panel" style="padding:4px 8px"><div class="table-wrap"><table class="ledger"><thead><tr><th>Card</th><th>Statement</th><th class="amt">Amount</th><th class="amt">Minimum</th><th>Due</th><th class="amt">Paid</th><th class="amt">Left to pay</th><th>Status</th><th></th></tr></thead><tbody>
        ${views.map(({ b, v }) => `<tr class="clickable" data-edit="card_bills:${b.id}"><td><b>${esc(acctName(b.account_id))}</b>${b.notes ? `<span class="sub">${esc(b.notes)}</span>` : ''}</td><td>${b.statement_month ? fmonth(b.statement_month.slice(0, 7)) : '—'}</td>
          <td class="amt">${money(b.statement_amount)}</td><td class="amt">${money(b.minimum_due)}</td><td style="white-space:nowrap">${fdate(b.due_date)}${v.daysLeft !== null && v.status !== 'Paid' && v.daysLeft >= 0 ? `<span class="sub">in ${v.daysLeft} days</span>` : ''}</td>
          <td class="amt">${money(b.paid_amount)}</td><td class="amt ${v.pending ? 'neg' : ''}">${money(v.pending)}</td><td>${tag(v.status)}</td>
          <td>${v.status !== 'Paid' && v.status !== 'Add statement' ? `<button class="btn small ghost" data-pay="${b.id}">Record payment</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div></div><p class="hint" style="margin-top:10px">Record payment adds a card bill payment transaction and updates this bill, so the card's balance goes down too.</p>`
        : empty('Add each card statement when it arrives to track what is due and when.', 'Add statement', 'card_bills')));
    $$('[data-pay]').forEach((btn) => btn.addEventListener('click', (e) => { e.stopPropagation(); payBill(btn.dataset.pay); }));
  }
  function payBill(id) {
    const b = S.data.card_bills.find((x) => x.id === id);
    const v = C.billView(b, today());
    openForm('transactions', { date: today(), type: 'Card Bill Payment', description: `${acctName(b.account_id)} bill payment`, amount: v.pending, to_account_id: b.account_id, from_account_id: null, category: 'Transfer / Payment', notes: null },
      { heading: 'Record bill payment', after: async (tx) => { await store.update('card_bills', b.id, { paid_amount: C.r2(C.num(b.paid_amount) + C.num(tx.amount)) }); } });
  }

  // ---------- EMIs & subscriptions ----------
  const priceTag = (r) => {
    if (r.previous_amount === null || r.previous_amount === undefined || !r.price_changed_at || C.daysBetween(r.price_changed_at, today()) > 90) return '';
    const up = C.num(r.amount) > C.num(r.previous_amount);
    return ` <span class="tag ${up ? 'red' : 'green'}" title="Changed on ${fdate(r.price_changed_at)}">Price ${up ? 'up' : 'down'} from ${money(r.previous_amount)}</span>`;
  };
  function vRecurring() {
    const items = (S.data.recurring || []).map((r) => ({ r, v: C.recurringView(r, today()) }));
    const act = items.filter((x) => !x.v.ended);
    const tbl = (list, title) => list.length ? `<section class="panel" style="margin-bottom:22px"><div class="panel-head"><h2>${title}</h2><span class="muted">${money(list.filter((x) => !x.v.ended && x.v.monthly).reduce((s, x) => s + x.v.monthly, 0))} a month</span></div><div class="table-wrap"><table class="ledger">
      <thead><tr><th>Name</th><th class="amt">Amount</th><th>Charged</th><th>Next charge</th><th>Ends</th><th class="amt">Months left</th><th>Account</th></tr></thead><tbody>
      ${list.sort((a, b) => (a.v.ended - b.v.ended) || (a.v.next || '9').localeCompare(b.v.next || '9')).map(({ r, v }) => `<tr class="clickable" data-edit="recurring:${r.id}"><td><b>${esc(r.name)}</b>${v.ended ? ' <span class="tag">Ended</span>' : ''}${r.auto_log ? ' <span class="tag green">Auto-added</span>' : ''}${priceTag(r)}${r.notes ? `<span class="sub">${esc(r.notes)}</span>` : ''}</td>
        <td class="amt">${money(r.amount)}</td><td>${esc(r.frequency || 'Monthly')}${r.debit_day ? `, day ${r.debit_day}` : ''}</td><td>${v.next ? fdate(v.next) : '—'}</td><td>${r.end_date ? fdate(r.end_date) : '<span class="muted">Ongoing</span>'}</td>
        <td class="amt">${v.monthsLeft === null ? '—' : v.monthsLeft}</td><td>${esc(acctName(r.account_id)) || '<span class="muted">—</span>'}</td></tr>`).join('')}
      </tbody></table></div></section>` : '';
    main(head('EMIs & subscriptions', `Monthly items add up to ${money(act.filter((x) => x.v.monthly).reduce((s, x) => s + x.v.monthly, 0))}. Quarterly and yearly charges are shown as they are, not split into months.`, '<button class="btn" data-add="recurring">Add EMI or subscription</button>') +
      (items.length ? tbl(items.filter((x) => x.r.kind === 'EMI'), 'EMIs') + tbl(items.filter((x) => x.r.kind !== 'EMI'), 'Subscriptions') +
        '<p class="hint">For EMIs, log only the interest, GST and fees as expenses. The principal is already counted in the card balance or loan.</p>'
        : empty('Add loans paid in EMIs and subscriptions like Netflix or Google One to see what goes out every month.', 'Add EMI or subscription', 'recurring')));
  }

  // ---------- investments ----------
  function vInvestments() {
    const inv = (S.data.investments || []).map((i) => ({ i, value: C.investmentValue(i, today()), mat: C.fdMaturityValue(i) }));
    const tInv = inv.reduce((s, x) => s + C.num(x.i.invested), 0), tVal = inv.reduce((s, x) => s + x.value, 0);
    main(head('Investments', inv.length ? `Invested ${money0(tInv)}, worth ${money0(tVal)} today (${signed(C.r2(tVal - tInv))} gain).` : '', '<button class="btn" data-add="investments">Add investment</button>') +
      (inv.length ? `<div class="panel" style="padding:4px 8px"><div class="table-wrap"><table class="ledger"><thead><tr><th>Name</th><th>Type</th><th class="amt">Invested</th><th class="amt">Value today</th><th class="amt">Gain</th><th class="amt">Rate</th><th>Matures</th><th class="amt">At maturity</th></tr></thead><tbody>
        ${inv.map(({ i, value, mat }) => `<tr class="clickable" data-edit="investments:${i.id}"><td><b>${esc(i.name)}</b><span class="sub">${esc([i.platform, i.notes].filter(Boolean).join(' · '))}</span></td><td>${esc(i.type)}</td>
          <td class="amt">${money(i.invested)}</td><td class="amt">${money(value)}</td><td class="amt">${signed(C.r2(value - C.num(i.invested)))}</td><td class="amt">${i.interest_rate ? (i.interest_rate * 100).toFixed(2) + '%' : i.monthly_sip ? 'SIP ' + money0(i.monthly_sip) : '—'}</td>
          <td>${fdate(i.maturity_date)}</td><td class="amt">${i.type === 'Fixed Deposit' && mat ? money(mat) : '—'}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="2">Total</td><td class="amt">${money(tInv)}</td><td class="amt">${money(tVal)}</td><td class="amt">${signed(C.r2(tVal - tInv))}</td><td colspan="3"></td></tr></tfoot></table></div></div>
        <p class="hint" style="margin-top:10px">Fixed deposit values are worked out daily: interest compounds every quarter, with simple interest for the days since the last quarter. For funds and stocks, update the current value yourself.</p>`
        : empty('Add fixed deposits, mutual funds, stocks, PPF and more. FD values grow automatically from the interest rate.', 'Add investment', 'investments')));
  }

  // ---------- people ----------
  function vPeople() {
    const people = C.ledgerByPerson(S.data.ledger || []);
    const entries = (S.data.ledger || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const rec = people.filter((p) => p.net > 0).reduce((s, p) => s + p.net, 0), pay = people.filter((p) => p.net < 0).reduce((s, p) => s - p.net, 0);
    main(head('Lent & borrowed', `People owe you ${money(rec)}. You owe ${money(pay)}. Entries for the same person are netted.`, '<button class="btn" data-add="ledger">Add entry</button>') +
      (entries.length ? `<div class="grid-2"><section class="panel"><div class="panel-head"><h2>By person</h2></div><table class="ledger"><thead><tr><th>Person</th><th class="amt">You lent</th><th class="amt">You borrowed</th><th class="amt">Balance</th></tr></thead><tbody>
        ${people.map((p) => `<tr><td><b>${esc(p.person)}</b><span class="sub">${p.net > 0 ? 'Owes you' : p.net < 0 ? 'You owe' : 'Settled'}${p.status === 'Overdue' ? ' · overdue' : ''}</span></td><td class="amt">${money(p.lent)}</td><td class="amt">${money(p.borrowed)}</td><td class="amt">${signed(p.net)}</td></tr>`).join('')}</tbody></table></section>
        <section class="panel"><div class="panel-head"><h2>All entries</h2><span class="muted">Click to update what was returned</span></div><table class="ledger"><tbody>
        ${entries.map((e) => `<tr class="clickable" data-edit="ledger:${e.id}"><td>${esc(e.person)}<span class="sub">${e.direction === 'Lent' ? 'Lent' : 'Borrowed'}${e.date ? ' on ' + fdate(e.date) : ''}${e.notes ? ' · ' + esc(e.notes) : ''}</span></td><td class="amt">${money(e.amount)}${C.num(e.returned) ? `<span class="sub">${money(e.returned)} back</span>` : ''}</td></tr>`).join('')}
        </tbody></table></section></div>` : empty('Track money you lend to friends and family, or borrow from them.', 'Add entry', 'ledger')));
  }

  // ---------- budget ----------
  function vBudget() {
    const mk = S.month || thisMonth();
    const bv = C.budgetView(S.data.budgets || [], S.data.transactions, mk);
    const flows = C.monthFlows(S.data.transactions, mk);
    const budgeted = new Set(bv.map((b) => b.category));
    const names = [...new Set(catOpts('expense').map((c) => c[0]).concat(Object.keys(flows.byCategory)))];
    const extra = names.filter((c) => !budgeted.has(c)).map((c) => ({ category: c, spent: flows.byCategory[c] || 0, monthly_limit: 0, used: null, isCat: catOpts('expense').some((x) => x[0] === c) }));
    const rows = bv.concat(extra).sort((a, b) => (b.monthly_limit > 0) - (a.monthly_limit > 0) || b.spent - a.spent);
    const lim = bv.reduce((s, b) => s + C.num(b.monthly_limit), 0);
    main(head('Budget', `${fmonth(mk)}: spent ${money(flows.expense)}${lim ? ` of ${money0(lim)} budgeted` : ''}. Type a limit and press Enter to save it.`,
      `<input type="month" value="${mk}" data-month aria-label="Month"><button class="btn" data-add="budgets">Add budget</button>`) +
      `<div class="panel" style="padding:4px 8px"><div class="table-wrap"><table class="ledger"><thead><tr><th>Category</th><th class="amt">Monthly limit</th><th class="amt">Spent</th><th class="amt">Left</th><th style="width:28%">Used</th></tr></thead><tbody>
      ${rows.map((b) => `<tr><td>${esc(b.category)}</td><td class="amt">${b.id || b.isCat ? `<input type="number" step="any" min="0" value="${C.num(b.monthly_limit) || ''}" placeholder="No limit" ${b.id ? `data-budget="${b.id}"` : `data-newbudget="${esc(b.category)}"`} aria-label="Limit for ${esc(b.category)}" style="width:120px;text-align:right">` : '<span class="muted">Not a category</span>'}</td>
        <td class="amt">${money(b.spent)}</td><td class="amt ${b.monthly_limit && b.spent > b.monthly_limit ? 'neg' : ''}">${b.monthly_limit ? money(C.r2(b.monthly_limit - b.spent)) : '—'}</td><td>${b.monthly_limit ? `<div class="row" style="flex-wrap:nowrap"><div style="flex:1">${meter(b.used, 0.8, 1)}</div><span class="num" style="width:44px;text-align:right">${pct(b.used)}</span></div>` : ''}</td></tr>`).join('')}
      </tbody><tfoot><tr><td>Total</td><td class="amt">${money(lim)}</td><td class="amt">${money(flows.expense)}</td><td class="amt">${lim ? money(C.r2(lim - flows.expense)) : '—'}</td><td></td></tr></tfoot></table></div></div>`);
    $('[data-month]').addEventListener('change', (e) => { S.month = e.target.value || null; render(); });
    $$('[data-budget],[data-newbudget]').forEach((inp) => {
      const save = async () => {
        const v = inp.value === '' ? 0 : +inp.value;
        try {
          if (inp.dataset.newbudget) { if (!v) return; await store.insert('budgets', { category: inp.dataset.newbudget, monthly_limit: v }); }
          else { const b = S.data.budgets.find((x) => x.id === inp.dataset.budget); if (C.num(b.monthly_limit) === v) return; await store.update('budgets', b.id, { monthly_limit: v }); }
          toast('Budget saved'); reload();
        } catch (e) { fail(e); }
      };
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
      inp.addEventListener('change', save);
    });
  }

  // ---------- analysis ----------
  const PALETTE = ['#E3B55B', '#4ADE9B', '#7AA2FF', '#FF6B7A', '#B490FF', '#5EEAD4', '#F59E6B', '#F472B6', '#A3E635', '#94A3B8', '#FCD34D', '#60A5FA'];
  function chart(id, cfg) {
    if (!window.Chart) { const el = $('#' + id); if (el) el.parentElement.innerHTML = '<p class="muted">Charts need an internet connection to load.</p>'; return; }
    Chart.defaults.font.family = "'Manrope', system-ui, sans-serif"; Chart.defaults.color = '#9C9A94'; Chart.defaults.borderColor = 'rgba(255,255,255,0.06)';
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) Chart.defaults.animation = false;
    S.charts.push(new Chart($('#' + id), cfg));
  }
  const rupeeTick = (v) => '₹' + (Math.abs(v) >= 100000 ? (v / 100000).toFixed(1) + 'L' : Math.abs(v) >= 1000 ? (v / 1000).toFixed(0) + 'k' : v);
  const tipMoney = { callbacks: { label: (c) => `${c.dataset.label || c.label}: ${money(c.parsed.y !== undefined ? c.parsed.y : c.parsed)}` } };
  function vAnalytics() {
    const mk = S.month || thisMonth();
    const N = +(S.params.n || 12);
    const tr = C.trend(S.data.transactions, mk, N);
    const f = C.monthFlows(S.data.transactions, mk);
    const cats = Object.entries(f.byCategory).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const merchants = C.topMerchants(S.data.transactions, mk, 10);
    const byAcct = C.spendByAccount(S.data.transactions, S.data.accounts, mk);
    const s = C.summary(S.data, today());
    const [y, m] = mk.split('-').map(Number);
    const daysIn = new Date(y, m, 0).getDate();
    const daysSoFar = mk === thisMonth() ? new Date().getDate() : daysIn;
    const exps = (S.data.transactions || []).filter((t) => t.type === 'Expense' && (t.date || '').startsWith(mk)).sort((a, b) => b.amount - a.amount);
    const prev = tr.length > 1 ? tr[tr.length - 2] : null;
    const active = tr.filter((t) => t.income || t.expense);
    const avgSpend = active.length ? active.reduce((a, b) => a + b.expense, 0) / active.length : 0;
    const savingsRate = f.income ? f.saved / f.income : null;
    const delta = prev && prev.expense ? (f.expense - prev.expense) / prev.expense : null;
    const credit = live().filter((a) => a.type === 'Credit');
    const stat = (label, value, note) => `<div class="fig"><div class="fig-label">${label}</div><div class="fig-value">${value}</div><div class="fig-note">${note || ''}</div></div>`;
    main(head('Analysis', `How your money moved in ${fmonth(mk)}, and over the last ${N} months.`,
      `<input type="month" value="${mk}" data-month aria-label="Month"><select data-n aria-label="Period">${[6, 12, 24].map((n) => `<option value="${n}" ${n === N ? 'selected' : ''}>Last ${n} months</option>`).join('')}</select>`) + `
      <section class="panel" style="margin-bottom:22px"><div class="figs" style="border-top:0;margin-top:0">
        ${stat('Spent this month', money0(f.expense), delta === null ? '' : `${delta > 0 ? 'Up' : 'Down'} ${pct(Math.abs(delta))} on ${fmonth(prev.month)}`)}
        ${stat('Saving rate', savingsRate === null ? '—' : pct(savingsRate), f.income ? `${money0(f.saved)} saved of ${money0(f.income)}` : 'No income recorded')}
        ${stat('Daily average', money0(f.expense / daysSoFar), `Over ${daysSoFar} days`)}
        ${stat('Average month', money0(avgSpend), `Spending over ${active.length} active months`)}
        ${stat('Biggest expense', exps[0] ? money0(exps[0].amount) : '—', exps[0] ? esc(exps[0].description) : '')}
      </div></section>
      <section class="panel" style="margin-bottom:22px"><div class="panel-head"><h2>Income and spending</h2><span class="muted">Spending is expenses minus refunds</span></div><div class="chart tall"><canvas id="ch-trend" aria-label="Income and spending by month" role="img"></canvas></div></section>
      <div class="grid-2" style="margin-bottom:22px">
        <section class="panel"><div class="panel-head"><h2>Where it went</h2><span class="muted">${fmonth(mk)}</span></div>${cats.length ? `<div class="chart"><canvas id="ch-cat" role="img" aria-label="Spending by category"></canvas></div>
          <table class="ledger" style="margin-top:12px"><tbody>${cats.map(([c, v], i) => `<tr><td><span aria-hidden="true" style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${PALETTE[i % PALETTE.length]};margin-right:8px"></span>${esc(c)}</td><td class="amt">${money(v)}</td><td class="amt muted">${pct(v / f.expense)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No spending recorded this month.</p>'}</section>
        <section class="panel"><div class="panel-head"><h2>Top places you spent</h2><span class="muted">${fmonth(mk)}</span></div>${merchants.length ? `<table class="ledger"><tbody>${merchants.map((x) => `<tr><td>${esc(x.name)}</td><td style="width:40%">${meter(x.total / merchants[0].total, 2, 2)}</td><td class="amt">${money(x.total)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Nothing yet.</p>'}
          <h3 style="margin:20px 0 6px">Spending by account</h3>${byAcct.length ? `<table class="ledger"><tbody>${byAcct.map((x) => `<tr><td>${esc(x.name)}</td><td class="amt">${money(x.total)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Nothing yet.</p>'}</section>
      </div>
      <div class="grid-2" style="margin-bottom:22px">
        <section class="panel"><div class="panel-head"><h2>What you have and owe</h2><span class="muted">Today</span></div><div class="chart"><canvas id="ch-bs" role="img" aria-label="Assets against obligations"></canvas></div></section>
        <section class="panel"><div class="panel-head"><h2>Card limit used</h2><span class="muted">${s.credit.totalLimit ? pct(s.credit.overallUtilisation) + ' overall' : ''}</span></div>${credit.length ? `<div class="chart"><canvas id="ch-util" role="img" aria-label="Credit used per card"></canvas></div><p class="hint">Keeping use under 30% helps your credit score.</p>` : '<p class="muted">No credit cards.</p>'}</section>
      </div>
      <section class="panel"><div class="panel-head"><h2>Spending by category over time</h2><span class="muted">Top 6 categories</span></div><div class="chart tall"><canvas id="ch-cattrend" role="img" aria-label="Category spending by month"></canvas></div></section>`);
    $('[data-month]').addEventListener('change', (e) => { S.month = e.target.value || null; render(); });
    $('[data-n]').addEventListener('change', (e) => { location.hash = '#/analytics?n=' + e.target.value; });
    const labels = tr.map((t) => fmonth(t.month));
    chart('ch-trend', { type: 'bar', data: { labels, datasets: [
      { label: 'Income', data: tr.map((t) => t.income), backgroundColor: '#4ADE9B', borderRadius: 4, maxBarThickness: 26 },
      { label: 'Spent', data: tr.map((t) => t.expense), backgroundColor: '#E3B55B', borderRadius: 4, maxBarThickness: 26 },
      { label: 'Saved', type: 'line', data: tr.map((t) => t.saved), borderColor: '#F4F1EA', backgroundColor: '#F4F1EA', pointRadius: 2, tension: 0.25 }] },
      options: { maintainAspectRatio: false, plugins: { tooltip: tipMoney, legend: { position: 'bottom' } }, scales: { y: { ticks: { callback: rupeeTick } }, x: { grid: { display: false } } } } });
    if (cats.length) chart('ch-cat', { type: 'doughnut', data: { labels: cats.map((c) => c[0]), datasets: [{ data: cats.map((c) => c[1]), backgroundColor: cats.map((_, i) => PALETTE[i % PALETTE.length]), borderColor: '#fff', borderWidth: 2 }] },
      options: { maintainAspectRatio: false, cutout: '62%', plugins: { legend: { display: false }, tooltip: tipMoney } } });
    chart('ch-bs', { type: 'bar', data: { labels: ['You have', 'You owe'], datasets: [
      { label: 'Bank, cash & wallets', data: [s.liquid, 0], backgroundColor: '#F4F1EA' }, { label: 'Investments', data: [s.invested, 0], backgroundColor: '#4ADE9B' },
      { label: 'Owed to you', data: [s.receivable, 0], backgroundColor: '#A7F3D0' }, { label: 'Credit cards', data: [0, s.cardOutstanding], backgroundColor: '#FF6B7A' },
      { label: 'Owed to people', data: [0, s.payable], backgroundColor: '#FFB3BD' }] },
      options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${money(c.parsed.x)}` } } }, scales: { x: { stacked: true, ticks: { callback: rupeeTick } }, y: { stacked: true, grid: { display: false } } } } });
    if (credit.length) {
      const seen = new Set(), g = [];
      credit.forEach((a) => { const c = s.credit.cards[a.id]; if (!c.limit) return; const k = c.shared ? c.group : a.id; if (seen.has(k)) return; seen.add(k); g.push({ name: c.shared ? c.group : a.name, u: c.utilisation }); });
      chart('ch-util', { type: 'bar', data: { labels: g.map((x) => x.name), datasets: [{ label: 'Used', data: g.map((x) => C.r2(x.u * 100)), backgroundColor: g.map((x) => (x.u > 0.7 ? '#FF6B7A' : x.u > 0.3 ? '#E3B55B' : '#4ADE9B')), borderRadius: 2, maxBarThickness: 22 }] },
        options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `${c.parsed.x}% of limit used` } } }, scales: { x: { max: 100, ticks: { callback: (v) => v + '%' } }, y: { grid: { display: false } } } } });
    }
    const totals = {}; tr.forEach((t) => Object.entries(t.byCategory).forEach(([c, v]) => (totals[c] = (totals[c] || 0) + v)));
    const top = Object.entries(totals).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 6).map((x) => x[0]);
    chart('ch-cattrend', { type: 'line', data: { labels, datasets: top.map((c, i) => ({ label: c, data: tr.map((t) => t.byCategory[c] || 0), borderColor: PALETTE[i], backgroundColor: PALETTE[i], tension: 0.25, pointRadius: 2 })) },
      options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom' }, tooltip: tipMoney }, scales: { y: { ticks: { callback: rupeeTick } }, x: { grid: { display: false } } } } });
  }

  // ---------- settings ----------
  function vSettings() {
    const cats = (S.data.categories || []).slice().sort((a, b) => a.kind.localeCompare(b.kind) || (a.sort || 0) - (b.sort || 0));
    main(head('Settings', '') + `<div class="grid-2">
      <section class="panel"><div class="panel-head"><h2>Profile</h2></div><form class="stack" data-profile style="gap:12px">
        <label class="f">Your name<input name="full_name" value="${esc((S.profile && S.profile.full_name) || '')}"></label>
        <label class="f">Email<input value="${esc(S.session.user.email || '')}" disabled></label>
        <label class="f">Main currency<select name="currency">${['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD'].map((c) => `<option ${((S.profile && S.profile.currency) || 'INR') === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
        <div><button class="btn">Save profile</button></div></form>
        ${store.mode === 'live' ? `<h3 style="margin:22px 0 8px">Change password</h3><form class="row" data-pw><input type="password" name="pw" minlength="8" placeholder="New password, 8+ characters" autocomplete="new-password" required style="flex:1"><button class="btn ghost">Update password</button></form>` : ''}
      </section>
      <section class="panel"><div class="panel-head"><h2>Categories</h2><button class="btn small" data-add="categories">Add category</button></div>
        <table class="ledger"><tbody>${cats.map((c) => `<tr><td>${esc(c.name)}</td><td class="muted">${c.kind === 'income' ? 'Income' : c.kind === 'transfer' ? 'Transfers' : 'Spending'}</td><td style="text-align:right">${c.kind !== 'transfer' ? `<button class="link" data-delcat="${c.id}">Remove</button>` : ''}</td></tr>`).join('')}</tbody></table>
      </section></div>
      <section class="panel" style="margin-top:22px"><div class="panel-head"><h2>Your data</h2></div>
        <p class="muted" style="margin-top:0">Download everything as a backup file, or start over.${store.mode === 'demo' ? ' You are in demo mode: data stays in this browser only.' : ' Only you can see your data.'}</p>
        <div class="row"><button class="btn ghost" data-backup>Download backup (JSON)</button><button class="btn ghost" data-restore>Restore from backup</button>${store.mode === 'demo' ? '<button class="btn ghost" data-sample>Load sample data</button>' : ''}<button class="btn ghost" data-wipe style="color:var(--red)">Delete all entries</button></div>
        <input type="file" accept=".json,application/json" id="jsonfile" hidden>
      </section>`);
    $('[data-profile]').addEventListener('submit', async (e) => { e.preventDefault(); const fd = new FormData(e.target); try { S.profile = await store.saveProfile(S.session.user.id, { full_name: fd.get('full_name'), currency: fd.get('currency') }); setCurrency(); toast('Profile saved'); render(); } catch (er) { fail(er); } });
    const pw = $('[data-pw]'); if (pw) pw.addEventListener('submit', async (e) => { e.preventDefault(); try { await store.updatePassword(new FormData(e.target).get('pw')); e.target.reset(); toast('Password updated'); } catch (er) { fail(er); } });
    $$('[data-delcat]').forEach((b) => b.addEventListener('click', async () => {
      if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Remove for good?'; b.style.color = 'var(--red)'; return; }
      const c = S.data.categories.find((x) => x.id === b.dataset.delcat);
      try { await store.remove('categories', c.id); const bud = (S.data.budgets || []).find((x) => x.category === c.name); if (bud) await store.remove('budgets', bud.id); toast('Category removed. Past entries keep their category name.'); reload(); } catch (e) { fail(e); }
    }));
    $('[data-backup]').addEventListener('click', () => download(`${APP.toLowerCase()}-backup-${today()}.json`, JSON.stringify({ app: APP, exported: new Date().toISOString(), data: S.data }, null, 2), 'application/json'));
    $('[data-restore]').addEventListener('click', () => $('#jsonfile').click());
    $('#jsonfile').addEventListener('change', (e) => restore(e.target.files[0]));
    const wipe = $('[data-wipe]');
    wipe.addEventListener('click', async () => {
      if (wipe.dataset.armed !== '1') { wipe.dataset.armed = '1'; wipe.textContent = 'Yes, delete every account and entry'; wipe.classList.add('danger'); wipe.style.color = '#fff'; return; }
      try { await store.wipe(); toast('All entries deleted'); reload(); } catch (e) { fail(e); }
    });
    wireSample();
  }
  // Restore from a backup file. Safe to run again: it only adds what's missing, so a restore that
  // stopped partway (page closed, connection dropped) can simply be run once more.
  async function restore(file) {
    if (!file) return;
    const busy = (m) => { const b = $('[data-restore]'); if (b) { b.disabled = !!m; b.textContent = m || 'Restore from backup'; } };
    try {
      const j = JSON.parse(await file.text()); const d = j.data || j;
      if (!Array.isArray(d.accounts)) throw new Error('This file is not a backup from this app.');
      busy('Restoring… keep this page open');
      const cur = await store.loadAll();
      const key = (...xs) => xs.map((x) => (x === null || x === undefined ? '' : typeof x === 'number' ? C.r2(x) : String(x).trim().toLowerCase())).join('|');
      const strip = (r) => { const { id, user_id, created_at, _book, ...rest } = r; return rest; };
      // accounts: match by name, add the missing ones
      const idMap = {}; let added = 0;
      for (const a of d.accounts) {
        const ex = (cur.accounts || []).find((x) => key(x.name) === key(a.name));
        if (ex) { idMap[a.id] = ex.id; continue; }
        const n = await store.insert('accounts', strip(a)); idMap[a.id] = n.id; added++;
      }
      const map = (r, keys) => { const o = strip(r); keys.forEach((k) => { if (o[k]) o[k] = idMap[o[k]] || null; }); return o; };
      const plan = [
        ['transactions', ['from_account_id', 'to_account_id'], (t) => key(t.date, t.type, t.amount, t.description, t.from_account_id, t.to_account_id)],
        ['card_bills', ['account_id'], (b) => key(b.account_id, b.statement_month, b.statement_amount, b.due_date)],
        ['recurring', ['account_id'], (r) => key(r.name, r.amount, r.account_id, r.end_date)],
        ['investments', [], (i) => key(i.name, i.invested, i.start_date)],
        ['ledger', [], (e) => key(e.person, e.direction, e.amount, e.date)],
        ['goals', ['account_id'], (g) => key(g.name, g.target)],
        ['rules', [], (r) => key(r.match_text)],
      ];
      for (const [t, keys, sig] of plan) {
        const rows = (d[t] || []).map((r) => map(r, keys));
        if (!rows.length) continue;
        // count what's already there, so true repeats (e.g. two identical small EMI charges) are kept
        const have = {}; (cur[t] || []).forEach((r) => { const k = sig(r); have[k] = (have[k] || 0) + 1; });
        const todo = rows.filter((r) => { const k = sig(r); if (have[k]) { have[k]--; return false; } return true; });
        if (!todo.length) continue;
        busy(`Restoring ${t.replace('_', ' ')}…`);
        if (store.bulkInsert) added += await store.bulkInsert(t, todo);
        else for (const r of todo) { await store.insert(t, r); added++; }
      }
      for (const b of d.budgets || []) {
        const ex = (cur.budgets || []).find((x) => x.category === b.category);
        if (ex) { if (C.num(ex.monthly_limit) !== C.num(b.monthly_limit) && C.num(b.monthly_limit)) await store.update('budgets', ex.id, { monthly_limit: b.monthly_limit, rollover: !!b.rollover }); }
        else { await store.insert('budgets', strip(b)); added++; }
      }
      busy(null);
      toast(added ? `Backup restored: ${added} entr${added === 1 ? 'y' : 'ies'} added` : 'Everything in this backup is already here');
      reload();
    } catch (e) { busy(null); fail(e); }
  }
  function vMore() {
    main(head('More', '') + `<div class="panel"><table class="ledger"><tbody>${NAV.filter(([k]) => !MOBILE_NAV.some((m) => m[0] === k)).map(([k, t]) => `<tr><td><a href="#/${k}" style="display:block;text-decoration:none">${t}</a></td></tr>`).join('')}
      <tr><td><button class="link" data-signout2>Sign out</button></td></tr></tbody></table></div>`);
    $('[data-signout2]').addEventListener('click', () => store.signOut());
  }

  // ---------- auth ----------
  function authLayout(form) {
    $('#app').innerHTML = `<div class="auth">
      <div class="auth-art">${guilloche()}<div class="brand">${MARK}</div>
        <div><h1>Your wealth, kept with care.</h1><p>Bank accounts, credit cards, EMIs, investments and money lent to friends, brought together in one quiet, honest balance sheet.</p></div>
        <div class="auth-rules" aria-hidden="true"><div><span>You have</span><span class="pos">₹4,82,300</span></div><div><span>Cards and people you owe</span><span class="owe">₹96,140</span></div><div><span>Net worth</span><span>₹3,86,160</span></div></div></div>
      <div class="auth-form"><div class="auth-card">${form}</div></div></div>`;
  }
  function renderAuth(mode) {
    mode = mode || S.authMode || 'signin';
    S.authMode = mode;
    const demo = store.mode === 'demo' ? '<div class="banner">Demo mode: accounts and data are saved only in this browser. Add your Supabase keys in assets/config.js to go live.</div>' : '';
    const google = CFG.GOOGLE_SIGN_IN && store.mode === 'live' ? '<button class="btn ghost" data-google type="button">Continue with Google</button><div class="or">or</div>' : '';
    const forms = {
      signin: `<h2>Sign in</h2>${demo}${google}<form class="stack" style="gap:12px" data-auth>
        <label class="f">Email<input type="email" name="email" required autocomplete="email"></label>
        <label class="f">Password<input type="password" name="password" required autocomplete="current-password" ${store.mode === 'demo' ? '' : 'minlength="6"'}></label>
        <button class="btn">Sign in</button></form><p class="muted" style="margin:0">New here? <button class="link" data-mode="signup">Create an account</button><br><button class="link" data-mode="forgot">Forgot password?</button></p>`,
      signup: `<h2>Create your account</h2>${demo}${google}<form class="stack" style="gap:12px" data-auth>
        <label class="f">Your name<input name="name" required autocomplete="name"></label>
        <label class="f">Email<input type="email" name="email" required autocomplete="email"></label>
        <label class="f">Password<input type="password" name="password" required minlength="8" autocomplete="new-password"><span class="hint">At least 8 characters.</span></label>
        <button class="btn">Create account</button></form><p class="muted" style="margin:0">Already have an account? <button class="link" data-mode="signin">Sign in</button></p>`,
      forgot: `<h2>Reset your password</h2><p class="muted" style="margin:0">We'll email you a link to set a new password.</p><form class="stack" style="gap:12px" data-auth>
        <label class="f">Email<input type="email" name="email" required autocomplete="email"></label><button class="btn">Send reset link</button></form>
        <p class="muted" style="margin:0"><button class="link" data-mode="signin">Back to sign in</button></p>`,
    };
    authLayout(forms[mode] + '<p class="neg err-line" aria-live="polite" style="margin:0"></p>');
    document.title = `Sign in · ${APP}`;
    $$('[data-mode]').forEach((b) => b.addEventListener('click', () => renderAuth(b.dataset.mode)));
    const g = $('[data-google]'); if (g) g.addEventListener('click', () => store.signInGoogle().catch(fail));
    $('[data-auth]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target), btn = $('button', e.target), err = $('.err-line');
      btn.disabled = true; err.textContent = '';
      try {
        if (window.TU) window.TU.justSignedIn = true;
        if (mode === 'signin') await store.signIn(fd.get('email'), fd.get('password'));
        else if (mode === 'signup') {
          const r = await store.signUp(fd.get('email'), fd.get('password'), fd.get('name'));
          if (!r.session) { authLayout(`<h2>Check your email</h2><p>We sent a confirmation link to <b>${esc(fd.get('email'))}</b>. Open it to finish creating your account, then sign in.</p><button class="link" data-mode="signin">Back to sign in</button>`); $('[data-mode]').addEventListener('click', () => renderAuth('signin')); return; }
        } else { await store.resetPassword(fd.get('email')); authLayout(`<h2>Check your email</h2><p>If an account exists for <b>${esc(fd.get('email'))}</b>, a reset link is on its way.</p><button class="link" data-mode="signin">Back to sign in</button>`); $('[data-mode]').addEventListener('click', () => renderAuth('signin')); return; }
      } catch (ex) { err.textContent = ex.message === 'Invalid login credentials' ? 'That email and password don’t match. Check them or reset your password.' : ex.message; btn.disabled = false; }
    });
    const first = $('input'); if (first) first.focus();
  }
  function renderReset() {
    authLayout(`<h2>Set a new password</h2><form class="stack" style="gap:12px" data-reset><label class="f">New password<input type="password" name="pw" required minlength="8" autocomplete="new-password"></label><button class="btn">Save password</button></form><p class="neg err-line"></p>`);
    $('[data-reset]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pw = new FormData(e.target).get('pw');
      try {
        if (S.params.token && store.resetWithToken) await store.resetWithToken(S.params.token, pw); else await store.updatePassword(pw);
        toast('Password saved'); location.hash = '#/dashboard';
      } catch (ex) { $('.err-line').textContent = ex.message; }
    });
  }

  function setCurrency() {
    const cur = (S.profile && S.profile.currency) || 'INR';
    moneyFmt = new Intl.NumberFormat(cur === 'INR' ? 'en-IN' : undefined, { style: 'currency', currency: cur, maximumFractionDigits: 2, minimumFractionDigits: 0 });
  }

  // ---------- boot ----------
  async function onSession(session, event) {
    const was = S.session && S.session.user && S.session.user.id;
    S.session = session;
    if (event === 'PASSWORD_RECOVERY') { location.hash = '#/reset'; }
    if (!session) { S.data = null; S.profile = null; return render(); }
    if (was === session.user.id && (S.data || S.loading)) return; // token refresh or duplicate event
    S.loading = true;
    $('#app').innerHTML = '<p style="padding:40px" class="muted">Loading your books…</p>';
    try {
      S.profile = await store.profile(session.user.id);
      setCurrency();
      if (store.books) {
        try { S.books = await store.books(); } catch (e) { S.books = null; }
        let saved = ''; try { saved = sessionStorage.getItem('tu-book') || ''; } catch (e) { /* */ }
        if (saved && S.books && S.books.shared.some((b) => b.owner_id === saved)) { S.book = saved; store.setBook(saved); } else { S.book = null; store.setBook(null); }
      }
      S.data = await store.loadAll();
      await afterLoad();
      parseRoute(); render();
      if (window.TU && window.TU.lock) window.TU.lock.onSignIn(session.user);
    } catch (e) { fail(e); } finally { S.loading = false; }
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'n' && S.session && S.data && !dlg.open && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !e.metaKey && !e.ctrlKey) { e.preventDefault(); if (window.TU.quickAdd) window.TU.quickAdd(); else openForm('transactions', null); }
  });
  try { if (localStorage.getItem('tu-privacy')) document.body.classList.add('privacy'); } catch (e) { /* */ }
  parseRoute();
  store.onAuth((s, e) => onSession(s, e));
  window.TU = Object.assign(window.TU || {}, {
    S, C, store, CFG, APP, $, $$, esc, money, money0, pct, fdate, fmonth, signed, acctName, live, acctOpts, catOpts, allTags, base, today, thisMonth,
    toast, fail, reload, render, openForm, FORMS, head, main, empty, meter, chart, PALETTE, rupeeTick, tipMoney, download, csvCell, parseCSV, addTxBtn, bookRole,
    MARK, payBill, overdraftMsg, TX_TYPES, MONTHS, budgetLine, destroyCharts, authLayout, vDashboard, greeting, firstName, guilloche, setFormValue: null,
  });
  function renderSetup(reconnect) {
    authLayout(`<h2>${reconnect ? 'Reconnect the database' : 'Finish setting up'}</h2><p class="muted" style="margin:0">${reconnect ? 'The database password was changed in hPanel, so the site can’t open the database. Enter the current password of the <b>u250373472_tallyup</b> database. Your data is safe.' : 'This is a one-time step for the site owner. Enter the password of the <b>u250373472_tallyup</b> database. You can see or change it in hPanel → Databases.'}</p>
      <form class="stack" style="gap:12px" data-setup><label class="f">Database password<input type="password" name="pw" required autocomplete="off"></label><button class="btn">Set up Tally Up</button></form><p class="neg err-line" aria-live="polite" style="margin:0"></p>`);
    document.title = `Set up · ${APP}`;
    $('[data-setup]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('button', e.target); btn.disabled = true; btn.textContent = 'Setting up…'; $('.err-line').textContent = '';
      try { await store.setup(new FormData(e.target).get('pw')); toast(reconnect ? 'Reconnected. Sign in again.' : 'All set. Create your account.'); setTimeout(() => location.reload(), 900); }
      catch (ex) { $('.err-line').textContent = ex.message; btn.disabled = false; btn.textContent = 'Set up Tally Up'; }
    });
    $('input').focus();
  }
  store.session().then((s) => onSession(s)).catch((e) => { if (e && e.setup) return renderSetup(e.reconnect); fail(e); onSession(null); });
})();
