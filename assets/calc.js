/* Calculation engine: pure functions, no DOM. Same logic as the Google Sheets trackers.
   Works in the browser (window.Calc) and in Node (module.exports) for tests. */
(function (root) {
  const DAY = 86400000;

  // ---------- dates ----------
  function toDate(d) {
    if (!d) return null;
    if (d instanceof Date) return new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const [y, m, day] = String(d).slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, day);
  }
  function iso(d) {
    d = toDate(d);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function monthKey(d) { return iso(d).slice(0, 7); }
  function addMonths(d, n) {
    d = toDate(d);
    const day = d.getDate();
    const r = new Date(d.getFullYear(), d.getMonth() + n, 1);
    const last = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate();
    r.setDate(Math.min(day, last));
    return r;
  }
  function monthsBetween(a, b) { // whole months from a to b (like DATEDIF "M")
    a = toDate(a); b = toDate(b);
    let m = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth();
    if (b.getDate() < a.getDate()) m -= 1;
    return Math.max(0, m);
  }
  function daysBetween(a, b) { return Math.round((toDate(b) - toDate(a)) / DAY); }
  const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
  const num = (x) => (x === null || x === undefined || x === '' || isNaN(+x) ? 0 : +x);

  // ---------- accounts ----------
  const LIABILITY_TYPES = ['Credit', 'Loan'];
  function accountBalances(accounts, txns) {
    const bal = {};
    for (const a of accounts) bal[a.id] = num(a.opening_balance);
    for (const t of txns) {
      const amt = num(t.amount);
      if (t.from_account_id && bal[t.from_account_id] !== undefined) {
        const a = accounts.find((x) => x.id === t.from_account_id);
        bal[a.id] += LIABILITY_TYPES.includes(a.type) ? amt : -amt;
      }
      if (t.to_account_id && bal[t.to_account_id] !== undefined) {
        const a = accounts.find((x) => x.id === t.to_account_id);
        bal[a.id] += LIABILITY_TYPES.includes(a.type) ? -amt : amt;
      }
    }
    for (const k in bal) bal[k] = r2(bal[k]);
    return bal;
  }

  // Credit lines: cards in the same limit_group share one limit.
  function creditView(accounts, balances) {
    const credit = accounts.filter((a) => a.type === 'Credit' && !a.archived);
    const groupOf = (a) => (a.limit_group && a.limit_group.trim()) || 'id:' + a.id;
    const used = {}, limit = {};
    for (const a of credit) {
      const g = groupOf(a);
      used[g] = (used[g] || 0) + balances[a.id];
      limit[g] = Math.max(limit[g] || 0, num(a.credit_limit));
    }
    const out = {};
    for (const a of credit) {
      const g = groupOf(a);
      const L = limit[g];
      out[a.id] = {
        group: g,
        shared: credit.filter((x) => groupOf(x) === g).length > 1,
        outstanding: balances[a.id],
        groupUsed: r2(used[g]),
        limit: L,
        available: L ? r2(L - used[g]) : null,
        utilisation: L ? used[g] / L : null,
      };
    }
    const totalLimit = Object.values(limit).reduce((s, x) => s + x, 0);
    const totalUsed = Object.values(used).reduce((s, x) => s + x, 0);
    return { cards: out, totalLimit, totalUsed: r2(totalUsed), overallUtilisation: totalLimit ? totalUsed / totalLimit : null };
  }

  // ---------- investments ----------
  // FDs: quarterly compounding on completed quarters, simple interest for the broken period (IDFC method).
  function investmentValue(inv, asOf) {
    const invested = num(inv.invested);
    if (inv.type === 'Fixed Deposit' && num(inv.interest_rate) > 0 && inv.start_date && invested > 0) {
      const start = toDate(inv.start_date);
      let end = toDate(asOf);
      if (inv.maturity_date && toDate(inv.maturity_date) < end) end = toDate(inv.maturity_date);
      if (end < start) end = start;
      const r = num(inv.interest_rate);
      const q = Math.floor(monthsBetween(start, end) / 3);
      const broken = daysBetween(addMonths(start, 3 * q), end);
      return r2(invested * Math.pow(1 + r / 4, q) * (1 + (r * broken) / 365));
    }
    if (inv.current_value !== null && inv.current_value !== undefined && inv.current_value !== '') return num(inv.current_value);
    return invested;
  }
  function fdMaturityValue(inv) {
    if (!inv.maturity_date) return null;
    return investmentValue(inv, inv.maturity_date);
  }

  // ---------- people (lent / borrowed), netted per person ----------
  function ledgerByPerson(entries) {
    const map = {};
    for (const e of entries) {
      const key = (e.person || '').trim();
      if (!key) continue;
      const p = (map[key] = map[key] || { person: key, lent: 0, borrowed: 0, entries: 0, overdue: false });
      const pending = Math.max(0, num(e.amount) - num(e.returned));
      if (e.direction === 'Lent') p.lent += pending; else p.borrowed += pending;
      p.entries += 1;
      if (pending > 0 && e.due_date && toDate(e.due_date) < toDate(new Date())) p.overdue = true;
    }
    return Object.values(map).map((p) => {
      const net = r2(p.lent - p.borrowed); // + they owe you, - you owe them
      return { ...p, lent: r2(p.lent), borrowed: r2(p.borrowed), net, status: net === 0 ? 'Settled' : p.overdue ? 'Overdue' : 'Open' };
    }).sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
  }

  // ---------- card bills ----------
  function billView(b, asOf) {
    const amt = b.statement_amount === null || b.statement_amount === '' || b.statement_amount === undefined ? null : num(b.statement_amount);
    const paid = num(b.paid_amount), min = num(b.minimum_due);
    const pending = amt === null ? null : r2(Math.max(0, amt - paid));
    const due = b.due_date ? toDate(b.due_date) : null;
    const daysLeft = due && pending ? daysBetween(asOf, due) : null;
    let status;
    if (amt === null) status = 'Add statement';
    else if (paid >= amt) status = 'Paid';
    else if (due && due < toDate(asOf)) status = 'Overdue';
    else if (min > 0 && paid >= min) status = 'Minimum paid';
    else status = 'Due';
    return { pending, daysLeft, status };
  }

  // ---------- EMIs & subscriptions ----------
  const FREQ_MONTHS = { Monthly: 1, Quarterly: 3, 'Half-yearly': 6, Yearly: 12 };
  function recurringView(r, asOf) {
    const today = toDate(asOf);
    const end = r.end_date ? toDate(r.end_date) : null;
    const ended = (end && end < today) || r.active === false;
    let monthsLeft = null;
    if (end) {
      monthsLeft = end < today ? 0 :
        (end.getFullYear() - today.getFullYear()) * 12 + end.getMonth() - today.getMonth() + (end.getDate() >= today.getDate() ? 1 : 0);
    }
    const freq = r.frequency || 'Monthly';
    const monthly = freq === 'Monthly' ? num(r.amount) : null; // non-monthly items are never converted
    // next charge date
    let next = null;
    if (!ended && r.debit_day) {
      const step = FREQ_MONTHS[freq] || 1;
      let anchor = r.start_date ? toDate(r.start_date) : new Date(today.getFullYear(), today.getMonth(), 1);
      let d = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
      const dayIn = (x) => new Date(x.getFullYear(), x.getMonth(), Math.min(r.debit_day, new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate()));
      let guard = 0;
      while (dayIn(d) < today && guard++ < 600) d = addMonths(d, step);
      next = dayIn(d);
      if (end && next > end) next = null;
    }
    return { monthly, monthsLeft, status: ended ? 'Ended' : 'Active', next: next ? iso(next) : null, ended };
  }

  // ---------- flows ----------
  function monthFlows(txns, mk) {
    let income = 0, expense = 0;
    const byCategory = {};
    for (const t of txns) {
      if (monthKey(t.date) !== mk) continue;
      const a = num(t.amount);
      if (t.type === 'Income') income += a;
      if (t.type === 'Expense' || t.type === 'Refund') {
        const sign = t.type === 'Expense' ? 1 : -1;
        expense += sign * a;
        for (const [cat, amt] of categoryParts(t)) byCategory[cat] = (byCategory[cat] || 0) + sign * amt;
      }
    }
    for (const k in byCategory) byCategory[k] = r2(byCategory[k]);
    return { income: r2(income), expense: r2(expense), saved: r2(income - expense), byCategory };
  }
  function trend(txns, endMonthKey, n) {
    const [y, m] = endMonthKey.split('-').map(Number);
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(y, m - 1 - i, 1);
      const mk = monthKey(d);
      out.push({ month: mk, ...monthFlows(txns, mk) });
    }
    return out;
  }
  function budgetView(budgets, txns, mk) {
    const flows = monthFlows(txns, mk).byCategory;
    return budgets.map((b) => {
      const spent = flows[b.category] || 0, limit = num(b.monthly_limit);
      return { ...b, spent: r2(spent), remaining: r2(limit - spent), used: limit ? spent / limit : null };
    });
  }
  function topMerchants(txns, mk, n) {
    const map = {};
    for (const t of txns) {
      if (mk && monthKey(t.date) !== mk) continue;
      if (t.type !== 'Expense' && t.type !== 'Refund') continue;
      const k = (t.description || '').replace(/\s*\(.*\)$/, '').trim() || 'Unnamed';
      map[k] = (map[k] || 0) + (t.type === 'Expense' ? num(t.amount) : -num(t.amount));
    }
    return Object.entries(map).map(([name, total]) => ({ name, total: r2(total) })).filter((x) => x.total > 0)
      .sort((a, b) => b.total - a.total).slice(0, n || 10);
  }
  function spendByAccount(txns, accounts, mk) {
    const map = {};
    for (const t of txns) {
      if (mk && monthKey(t.date) !== mk) continue;
      if (t.type !== 'Expense') continue;
      const a = accounts.find((x) => x.id === t.from_account_id);
      const k = a ? a.name : 'No account';
      map[k] = (map[k] || 0) + num(t.amount);
    }
    return Object.entries(map).map(([name, total]) => ({ name, total: r2(total) })).sort((a, b) => b.total - a.total);
  }


  // ---------- split transactions ----------
  // A transaction can carry splits: [{category, amount}]. Parts that don't add up fall back to the main category.
  function parseSplits(t) {
    let sp = t.splits;
    if (typeof sp === 'string') { try { sp = JSON.parse(sp); } catch (e) { sp = null; } }
    return Array.isArray(sp) ? sp.filter((x) => x && x.category && num(x.amount) > 0) : [];
  }
  function categoryParts(t) {
    const a = num(t.amount), sp = parseSplits(t);
    if (!sp.length) return [[t.category || 'Uncategorised', a]];
    const used = sp.reduce((s, x) => s + num(x.amount), 0);
    const parts = sp.map((x) => [x.category, num(x.amount)]);
    if (a - used > 0.004) parts.push([t.category || 'Uncategorised', r2(a - used)]);
    return parts;
  }

  // ---------- budgets with rollover and frameworks ----------
  // Rollover: unused budget carries into the next month; overspending is taken off next month (looks back up to 12 months).
  function budgetViewRollover(budgets, txns, mk) {
    const cache = {};
    const spentIn = (m) => (cache[m] = cache[m] || monthFlows(txns, m).byCategory);
    return budgets.map((b) => {
      const limit = num(b.monthly_limit);
      const spent = r2(spentIn(mk)[b.category] || 0);
      let carry = 0;
      if (b.rollover && limit) {
        const months = [];
        for (let i = 12; i >= 1; i--) months.push(monthKey(addMonths(toDate(mk + '-01'), -i)));
        const firstSpend = (txns || []).reduce((m, t) => (t.date && (!m || t.date < m) ? t.date : m), null);
        for (const m of months) {
          if (!firstSpend || m < firstSpend.slice(0, 7)) continue;
          carry = carry + limit - (spentIn(m)[b.category] || 0);
        }
        carry = r2(carry);
      }
      const available = r2(limit + carry);
      return { ...b, spent, carry, available, remaining: r2(available - spent), used: available > 0 ? spent / available : limit ? (spent > 0 ? 1.01 : 0) : null };
    });
  }
  const DEFAULT_GROUPS = { 'Rent': 'Needs', 'Groceries': 'Needs', 'Bills & Utilities': 'Needs', 'Health': 'Needs', 'Fuel & Transport': 'Needs', 'EMI': 'Needs', 'Education': 'Needs',
    'Food & Dining': 'Wants', 'Shopping': 'Wants', 'Entertainment': 'Wants', 'Travel': 'Wants', 'Personal Care': 'Wants', 'Subscriptions': 'Wants', 'Gifts & Donations': 'Wants', 'Business': 'Needs', 'Other Expense': 'Wants' };
  function groupOfCategory(name, categories) {
    const c = (categories || []).find((x) => x.name === name);
    return (c && c.grp) || DEFAULT_GROUPS[name] || 'Wants';
  }
  // 50/30/20: needs, wants, and savings (income minus spending) against income.
  function rule503020(txns, categories, mk) {
    const f = monthFlows(txns, mk);
    const g = { Needs: 0, Wants: 0 };
    for (const [c, v] of Object.entries(f.byCategory)) { const k = groupOfCategory(c, categories); if (k === 'Needs' || k === 'Wants') g[k] += v; }
    const invested = (txns || []).filter((t) => t.type === 'Investment' && monthKey(t.date) === mk).reduce((s, t) => s + num(t.amount), 0);
    const income = f.income;
    const savings = r2(income - g.Needs - g.Wants);
    return { income, needs: r2(g.Needs), wants: r2(g.Wants), savings, invested: r2(invested),
      target: { needs: r2(income * 0.5), wants: r2(income * 0.3), savings: r2(income * 0.2) } };
  }

  // ---------- debt payoff (snowball vs avalanche) ----------
  // debts: [{name, balance, rate (yearly, 0.36 = 36%), min}]; extra: amount paid on top of minimums each month.
  function payoffPlan(debts, extra, method) {
    let list = debts.filter((d) => num(d.balance) > 0).map((d) => ({ name: d.name, bal: num(d.balance), rate: num(d.rate), min: Math.max(num(d.min), 1), paidOffMonth: null, interest: 0 }));
    if (!list.length) return { months: 0, interest: 0, order: [], series: [0], stuck: false };
    const order = () => list.filter((d) => d.bal > 0.005).sort(method === 'avalanche' ? (a, b) => b.rate - a.rate || a.bal - b.bal : (a, b) => a.bal - b.bal || b.rate - a.rate);
    const budget = list.reduce((s, d) => s + d.min, 0) + Math.max(0, num(extra));
    let month = 0, totalInterest = 0; const series = [r2(list.reduce((s, d) => s + d.bal, 0))]; const finished = [];
    while (list.some((d) => d.bal > 0.005) && month < 600) {
      month++;
      for (const d of list) if (d.bal > 0) { const i = d.bal * d.rate / 12; d.bal += i; d.interest += i; totalInterest += i; }
      let pool = budget;
      for (const d of list) if (d.bal > 0) { const p = Math.min(d.min, d.bal); d.bal -= p; pool -= p; }
      for (const d of order()) { if (pool <= 0) break; const p = Math.min(pool, d.bal); d.bal -= p; pool -= p; }
      for (const d of list) if (d.bal <= 0.005 && d.paidOffMonth === null) { d.bal = 0; d.paidOffMonth = month; finished.push(d.name); }
      series.push(r2(list.reduce((s, d) => s + d.bal, 0)));
      if (month > 2 && series[month] >= series[month - 1] && series[month] > 0) return { months: null, interest: r2(totalInterest), order: finished, series, stuck: true, debts: list };
    }
    return { months: month, interest: r2(totalInterest), order: finished, series, stuck: month >= 600, debts: list.map((d) => ({ ...d, interest: r2(d.interest) })) };
  }

  // ---------- planner: repayment plan and goal budget ----------
  // Average monthly income and spending by category over the last n months that have entries.
  function planBaseline(state, asOf, n) {
    n = n || 3; const d = toDate(asOf); const flows = [];
    for (let i = 1; i <= 12 && flows.length < n; i++) { const mk = monthKey(new Date(d.getFullYear(), d.getMonth() - i, 1)); const f = monthFlows(state.transactions || [], mk); if (f.income || f.expense) flows.push({ month: mk, ...f }); }
    if (!flows.length) { const mk = monthKey(d); const f = monthFlows(state.transactions || [], mk); if (f.income || f.expense) flows.push({ month: mk, ...f }); }
    const k = flows.length || 1, byCategory = {};
    for (const f of flows) for (const [c, v] of Object.entries(f.byCategory)) byCategory[c] = (byCategory[c] || 0) + v / k;
    for (const c in byCategory) { byCategory[c] = r2(byCategory[c]); if (byCategory[c] <= 0) delete byCategory[c]; }
    const income = r2(flows.reduce((a, f) => a + f.income, 0) / k), expense = r2(flows.reduce((a, f) => a + f.expense, 0) / k);
    return { months: flows.map((f) => f.month), income, expense, surplus: r2(income - expense), byCategory };
  }
  // Everything the user has to repay: cards, pay-later, credit lines, loans, and money borrowed from people.
  function debtList(state, asOf) {
    const s = summary(state, asOf); const out = [];
    for (const a of (state.accounts || []).filter((x) => !x.archived && ['Credit', 'Loan'].includes(x.type))) {
      const bal = r2(s.balances[a.id]); if (!(bal > 0.5)) continue;
      const kind = a.type === 'Loan' ? 'Loan' : a.card_kind || (/pay ?later|postpaid|simpl|lazypay/i.test(a.name) ? 'Pay later' : /anytime|credit line|flexi/i.test(a.name) ? 'Credit line' : 'Credit card');
      const defRate = kind === 'Loan' ? 0.11 : kind === 'Pay later' ? 0 : kind === 'Credit line' ? 0.16 : 0.42;
      const rate = num(a.interest_rate) || defRate;
      let min = num(a.min_payment);
      if (!min) min = kind === 'Pay later' ? bal : kind === 'Loan' ? Math.max(500, bal * 0.02) : kind === 'Credit line' ? Math.max(500, bal * 0.03) : Math.max(200, bal * 0.05);
      out.push({ id: a.id, name: a.name, kind, balance: bal, rate, min: r2(Math.min(min, bal)), assumedRate: !num(a.interest_rate), assumedMin: !num(a.min_payment), due_day: a.due_day || null });
    }
    const pending = {};
    for (const e of state.ledger || []) { const k = (e.person || '').trim(); if (!k) continue; const p = (pending[k] = pending[k] || { due: null }); const left = Math.max(0, num(e.amount) - num(e.returned)); if (e.direction === 'Borrowed' && left > 0 && e.due_date && (!p.due || e.due_date < p.due)) p.due = e.due_date; }
    for (const p of s.people.filter((x) => x.net < -0.5)) {
      const bal = -p.net, due = (pending[p.person] || {}).due;
      const months = due ? Math.max(1, monthsBetween(asOf, due) + 1) : null;
      out.push({ id: 'person:' + p.person, name: p.person, kind: 'Borrowed', balance: bal, rate: 0, min: months ? r2(bal / months) : 0, due_date: due || null, assumedRate: false, assumedMin: false });
    }
    return out;
  }
  // Month-by-month repayment with a fixed monthly amount. Minimums first, the rest to the debt chosen by the method.
  function repaySchedule(debts, monthly, method, lump) {
    const list = debts.filter((d) => num(d.balance) > 0).map((d) => ({ ...d, bal: num(d.balance), payoff: null, interest: 0 }));
    let cash = Math.max(0, num(lump));
    const pick = () => list.filter((d) => d.bal > 0.005).sort(method === 'snowball'
      ? (a, b) => (a.kind === 'Borrowed') - (b.kind === 'Borrowed') || a.bal - b.bal
      : (a, b) => (a.kind === 'Borrowed') - (b.kind === 'Borrowed') || b.rate - a.rate || a.bal - b.bal);
    const lumpPaid = {};
    for (const d of pick()) { if (cash <= 0) break; const p = Math.min(cash, d.bal); d.bal -= p; cash -= p; lumpPaid[d.id] = r2(p); if (d.bal <= 0.005) { d.bal = 0; d.payoff = 0; } }
    const mins = list.reduce((a, d) => a + (d.bal > 0 ? Math.min(d.min, d.bal) : 0), 0);
    const schedule = []; let m = 0, interest = 0;
    const total = () => list.reduce((a, d) => a + Math.max(d.bal, 0), 0);
    if (num(monthly) + 0.5 < mins) return { stuck: true, short: r2(mins - num(monthly)), mins: r2(mins), months: null, interest: null, schedule, debts: list, lumpPaid };
    while (total() > 0.005 && m < 480) {
      m++; const pays = {};
      for (const d of list) if (d.bal > 0) { const i = d.bal * d.rate / 12; d.bal += i; d.interest += i; interest += i; }
      let pool = num(monthly);
      for (const d of list) if (d.bal > 0) { const p = Math.min(d.min, d.bal, pool); d.bal -= p; pool -= p; pays[d.id] = (pays[d.id] || 0) + p; }
      for (const d of pick()) { if (pool <= 0.005) break; const p = Math.min(pool, d.bal); d.bal -= p; pool -= p; pays[d.id] = (pays[d.id] || 0) + p; }
      for (const d of list) if (d.bal <= 0.005 && d.payoff === null) { d.bal = 0; d.payoff = m; }
      for (const k in pays) pays[k] = r2(pays[k]);
      schedule.push({ month: m, pays, left: r2(total()) });
      if (m > 3 && schedule[m - 1].left >= schedule[m - 2].left && schedule[m - 1].left > 0) return { stuck: true, short: 0, mins: r2(mins), months: null, interest: r2(interest), schedule, debts: list, lumpPaid };
    }
    const order = list.filter((d) => d.payoff !== null).sort((a, b) => a.payoff - b.payoff).map((d) => d.id);
    return { stuck: m >= 480, months: m, interest: r2(interest), schedule, order, mins: r2(mins), debts: list.map((d) => ({ ...d, interest: r2(d.interest) })), lumpPaid };
  }
  // Phases of a schedule: which debt gets the extra money from which month to which.
  function repayPhases(plan) {
    if (!plan || plan.stuck) return [];
    const by = Object.fromEntries(plan.debts.map((d) => [d.id, d]));
    const phases = []; let start = 1;
    for (const id of plan.order) {
      const d = by[id]; if (d.payoff === 0 || num(d.min) >= num(d.balance)) continue;
      if (d.payoff < start) continue;
      const rows = plan.schedule.slice(start - 1, d.payoff);
      const avg = rows.length ? r2(rows.reduce((a, r) => a + (r.pays[id] || 0), 0) / rows.length) : 0;
      phases.push({ id, name: d.name, from: start, to: d.payoff, monthly: avg });
      start = d.payoff + 1;
    }
    return phases;
  }
  const PROTECTED = ['Rent', 'EMI', 'Bills & Utilities', 'Health', 'Education', 'Business'];
  // A complete monthly budget that frees up `need` a month for a goal (and `reserve` for repayments).
  function goalBudget({ income, byCategory, categories, need, reserve, overrides }) {
    const up = (x) => Math.ceil(x / 100) * 100, down = (x) => Math.floor(x / 100) * 100;
    const lines = Object.entries(byCategory || {}).filter(([, v]) => v > 0).map(([c, v]) => ({ category: c, usual: r2(v), group: groupOfCategory(c, categories), plan: up(v), protected: PROTECTED.includes(c) }))
      .sort((a, b) => b.usual - a.usual);
    const spend = () => lines.reduce((a, l) => a + l.plan, 0);
    let room = num(income) - spend() - num(reserve);
    let short = num(need) - room;
    const wants = lines.filter((l) => l.group === 'Wants' && !l.protected), needs = lines.filter((l) => l.group !== 'Wants' && !l.protected);
    const cut = (group, maxRate) => {
      const base = group.reduce((a, l) => a + l.usual, 0); if (short <= 0 || !base) return;
      const rate = Math.min(maxRate, short / base);
      for (const l of group) l.plan = Math.max(0, down(l.usual * (1 - rate)));
      room = num(income) - spend() - num(reserve); short = num(need) - room;
    };
    cut(wants, 0.35); cut(needs, 0.1);
    for (const o of overrides || []) { const l = lines.find((x) => x.category === o.category); if (l && num(o.limit) >= 0 && num(o.limit) <= l.usual * 1.5 + 100) { l.plan = Math.round(num(o.limit)); l.ai = o.reason || true; } }
    room = num(income) - spend() - num(reserve);
    const saving = r2(Math.max(0, Math.min(num(need), room)));
    for (const l of lines) l.change = r2(l.plan - l.usual);
    return { lines, spend: r2(spend()), reserve: r2(num(reserve)), saving, spare: r2(Math.max(0, room - saving)), short: r2(Math.max(0, num(need) - saving)), reachable: saving >= num(need) - 1 };
  }

  // ---------- loan amortization ----------
  // From today's outstanding balance, yearly rate and monthly EMI, with optional lump-sum prepayment now and extra each month.
  function amortize(balance, rate, emi, lump, extraMonthly) {
    let bal = Math.max(0, num(balance) - num(lump)); const r = num(rate) / 12; const pay = num(emi) + num(extraMonthly);
    const rows = []; let interest = 0, m = 0;
    if (pay <= bal * r && bal > 0) return { months: null, interest: null, rows: [], neverEnds: true };
    while (bal > 0.005 && m < 600) {
      m++; const i = bal * r; const principal = Math.min(pay - i, bal); bal -= principal; interest += i;
      rows.push({ month: m, payment: r2(principal + i), principal: r2(principal), interest: r2(i), balance: r2(Math.max(bal, 0)) });
    }
    return { months: m, interest: r2(interest), rows, neverEnds: false };
  }
  // EMI for a principal, yearly rate and number of months.
  function emiFor(principal, rate, months) {
    const r = num(rate) / 12, n = num(months), p = num(principal);
    if (!n) return 0; if (!r) return r2(p / n);
    return r2(p * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1));
  }

  // ---------- returns ----------
  function cagr(invested, value, startDate, asOf) {
    const years = daysBetween(startDate, asOf) / 365.25;
    if (!(num(invested) > 0) || !(num(value) > 0) || years < 0.08) return null;
    return Math.pow(num(value) / num(invested), 1 / years) - 1;
  }
  // flows: [{date, amount}] with money going in negative and value today positive.
  function xirr(flows) {
    const f = flows.filter((x) => num(x.amount) !== 0 && x.date).map((x) => ({ t: toDate(x.date).getTime(), a: num(x.amount) }));
    if (f.length < 2 || !f.some((x) => x.a > 0) || !f.some((x) => x.a < 0)) return null;
    const t0 = Math.min(...f.map((x) => x.t));
    const npv = (r) => f.reduce((s, x) => s + x.a / Math.pow(1 + r, (x.t - t0) / (365.25 * DAY)), 0);
    let lo = -0.99, hi = 10, flo = npv(lo), fhi = npv(hi);
    if (flo * fhi > 0) return null;
    for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2, fm = npv(mid); if (Math.abs(fm) < 1e-7) return mid; if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; } }
    return (lo + hi) / 2;
  }
  function portfolioXirr(investments, asOf) {
    const flows = [];
    for (const i of investments || []) {
      if (!i.start_date || !(num(i.invested) > 0)) continue;
      flows.push({ date: i.start_date, amount: -num(i.invested) });
      flows.push({ date: iso(asOf), amount: investmentValue(i, asOf) });
    }
    return xirr(flows);
  }
  function allocation(investments, asOf) {
    const m = {};
    for (const i of investments || []) m[i.type || 'Other'] = (m[i.type || 'Other'] || 0) + investmentValue(i, asOf);
    return Object.entries(m).map(([type, value]) => ({ type, value: r2(value) })).filter((x) => x.value > 0).sort((a, b) => b.value - a.value);
  }

  // ---------- FIRE ----------
  // Years until savings + returns cover yearly spending at a safe withdrawal rate, with inflation.
  function fire({ corpus, monthlySaving, annualExpenses, returnRate, inflation, swr }) {
    let c = num(corpus), exp = num(annualExpenses), years = 0; const series = [{ year: 0, corpus: r2(c), target: r2(exp / swr) }];
    if (!(exp > 0) || !(swr > 0)) return { years: null, target: null, series };
    const saveYear = num(monthlySaving) * 12;
    while (c < exp / swr && years < 60) {
      years++; c = c * (1 + returnRate) + saveYear * (1 + returnRate / 2); exp *= 1 + inflation;
      series.push({ year: years, corpus: r2(c), target: r2(exp / swr) });
    }
    return { years: c >= exp / swr ? years : null, target: r2(num(annualExpenses) / swr), futureTarget: r2(exp / swr), series };
  }

  // ---------- auto-categorisation rules ----------
  // rules: [{match_text, category, tags, type}]; the first rule whose text appears in the description wins.
  function applyRules(rules, t) {
    const d = (t.description || '').toLowerCase();
    if (!d) return null;
    for (const r of rules || []) {
      const words = String(r.match_text || '').toLowerCase().split(/\s*(?:,|\bor\b)\s*/).map((w) => w.trim()).filter(Boolean);
      if (words.some((w) => d.includes(w))) return { category: r.category || null, tags: r.tags || null, type: r.type || null };
    }
    return null;
  }

  // ---------- bank SMS / email alert parsing (India) ----------
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  function parseDateLoose(s) {
    let m = s.match(/\b(\d{1,2})[-/ .]([A-Za-z]{3})[a-z]*[-/ .,]*(\d{2,4})\b/);
    if (m && MON[m[2].toLowerCase()]) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; return `${y}-${String(MON[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
    m = s.match(/\b(\d{4})-(\d{2})-(\d{2})\b/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = s.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
    if (m) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; if (+m[2] <= 12) return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
    return null;
  }
  function parseBankMessage(text) {
    const s = String(text || '').replace(/\s+/g, ' ').trim();
    if (!s) return null;
    const am = s.match(/(?:INR|Rs\.?|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
    if (!am) return null;
    const amount = parseFloat(am[1].replace(/,/g, ''));
    if (!(amount > 0)) return null;
    const lower = s.toLowerCase();
    if (/\b(otp|one time password)\b/.test(lower)) return null;
    const isCredit = /\b(credited|received|deposited|refund(?:ed)?|reversed|cashback)\b/.test(lower) && !/\bdebited\b/.test(lower.split(/credited|received/)[0] || '');
    const isDebit = /\b(debited|spent|paid|sent|withdrawn|purchase|charged|txn of|used for|payment of|deducted)\b/.test(lower);
    if (!isCredit && !isDebit) return null;
    let merchant = null;
    const pats = [/\bat\s+([A-Za-z0-9&'.*@\- ]{2,40}?)(?=\s+(?:on|via|ref|txn|using|with|avl|avbl|\.|for)\b|[.,;]|$)/i,
      /\bto\s+(?:VPA\s+)?([A-Za-z0-9&'.*@\- ]{2,40}?)(?=\s+(?:on|via|ref|txn|upi|from|\.)\b|[.,;(]|$)/i,
      /\bfrom\s+(?:VPA\s+)?([A-Za-z0-9&'.*@\- ]{2,40}?)(?=\s+(?:on|via|ref|txn|upi|\.)\b|[.,;(]|$)/i,
      /\bInfo:?\s*([A-Za-z0-9&'.*@/\- ]{2,40}?)(?=[.,;]|\s+Avl|$)/i];
    for (const p of pats) { const m = s.match(p); if (m && !/^(a\/c|ac|acct|account|your|xx|card)\b/i.test(m[1].trim())) { merchant = m[1].trim().replace(/\s{2,}/g, ' '); break; } }
    const last4 = (s.match(/(?:a\/c|ac|acct|account|card)[^0-9]{0,12}(?:x+|\*+)?\s?(\d{3,4})\b/i) || s.match(/\b(?:xx|XX|\*\*)(\d{3,4})\b/) || [])[1] || null;
    const isCard = /\bcard\b/i.test(s);
    const isUpi = /\bupi\b|vpa|@\w+/i.test(s);
    return { amount, type: isCredit && !isDebit ? 'Income' : isCredit && /refund|reversed/.test(lower) ? 'Refund' : 'Expense', direction: isCredit && !isDebit ? 'in' : 'out',
      description: merchant || (isUpi ? 'UPI payment' : isCard ? 'Card payment' : 'Bank transaction'), date: parseDateLoose(s), last4, channel: isUpi ? 'UPI' : isCard ? 'Card' : 'Bank', raw: s };
  }
  function parseBankMessages(text) {
    const chunks = String(text || '').split(/\n\s*\n|\n(?=(?:Dear|Your|Rs|INR|₹|A\/c|Acct|Sent|Spent|Paid|Received|Credited|Debited)\b)/i);
    return chunks.map(parseBankMessage).filter(Boolean);
  }
  function matchAccountByLast4(accounts, last4) {
    if (!last4) return null;
    const a = (accounts || []).find((x) => !x.archived && ((x.name || '').includes(last4) || (x.last4 && String(x.last4) === last4)));
    return a ? a.id : null;
  }

  // ---------- OFX statement parsing ----------
  function parseOFX(text) {
    const out = [];
    const blocks = String(text || '').split(/<STMTTRN>/i).slice(1);
    const tag = (b, n) => { const m = b.match(new RegExp('<' + n + '>([^<\\r\\n]*)', 'i')); return m ? m[1].trim() : ''; };
    for (const b of blocks) {
      const amt = parseFloat(tag(b, 'TRNAMT')); const d = tag(b, 'DTPOSTED');
      if (!amt || !/^\d{8}/.test(d)) continue;
      const name = tag(b, 'NAME') || tag(b, 'MEMO') || 'Imported';
      out.push({ date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, amount: Math.abs(amt), type: amt < 0 ? 'Expense' : 'Income', description: name, notes: tag(b, 'MEMO') && tag(b, 'NAME') ? tag(b, 'MEMO') : null });
    }
    return out;
  }

  // ---------- tax (India, financial year April–March) ----------
  const TAX_SECTIONS = { '80C': 150000, '80CCD(1B)': 50000, '80D': 25000, '80E': null, '80G': null, '80TTA': 10000, '24(b) Home loan interest': 200000, 'HRA': null, 'Business expense': null };
  function fyOf(d) { const x = toDate(d); return x.getMonth() >= 3 ? x.getFullYear() : x.getFullYear() - 1; }
  function taxSummary(state, fy) {
    const items = [];
    for (const t of state.transactions || []) if (t.tax_section && t.date && fyOf(t.date) === fy) items.push({ date: t.date, section: t.tax_section, description: t.description, amount: num(t.amount), source: 'Transaction' });
    for (const i of state.investments || []) if (i.tax_section && i.start_date && fyOf(i.start_date) === fy) items.push({ date: i.start_date, section: i.tax_section, description: i.name, amount: num(i.invested), source: 'Investment' });
    const by = {};
    for (const it of items) by[it.section] = (by[it.section] || 0) + it.amount;
    const sections = Object.entries(by).map(([section, total]) => ({ section, total: r2(total), limit: TAX_SECTIONS[section] ?? null, claimable: r2(TAX_SECTIONS[section] ? Math.min(total, TAX_SECTIONS[section]) : total) }));
    return { items: items.sort((a, b) => a.date.localeCompare(b.date)), sections };
  }

  // ---------- spending by day (heatmap) and cash flow (sankey) ----------
  function dailySpend(txns, fromIso, toIso) {
    const m = {};
    for (const t of txns || []) {
      if (!t.date || t.date < fromIso || t.date > toIso) continue;
      if (t.type === 'Expense') m[t.date] = (m[t.date] || 0) + num(t.amount);
      if (t.type === 'Refund') m[t.date] = (m[t.date] || 0) - num(t.amount);
    }
    return m;
  }
  function cashFlow(txns, mk) {
    const income = {}, f = monthFlows(txns, mk);
    for (const t of txns || []) if (t.type === 'Income' && monthKey(t.date) === mk) income[t.category || 'Other Income'] = (income[t.category || 'Other Income'] || 0) + num(t.amount);
    const invested = (txns || []).filter((t) => t.type === 'Investment' && monthKey(t.date) === mk).reduce((s, t) => s + num(t.amount), 0);
    return { income, spend: f.byCategory, invested: r2(invested), totalIn: f.income, totalOut: f.expense };
  }

  // ---------- foreign currency ----------
  function convert(amount, rate) { return r2(num(amount) * (num(rate) || 1)); }



  // ---------- bank, cash and wallet balances can never go below zero ----------
  const NO_OVERDRAFT = ['Bank', 'Cash', 'Wallet'];
  // Returns the accounts that would end up below zero if `rows` were saved (replacing `replaceIds`), or [] if fine.
  function overdrafts(accounts, txns, rows, replaceIds) {
    const skip = new Set(replaceIds || []);
    const after = accountBalances(accounts, (txns || []).filter((t) => !skip.has(t.id)).concat(rows || []));
    const before = accountBalances(accounts, txns || []);
    const touched = new Set((rows || []).flatMap((r) => [r.from_account_id, r.to_account_id]).filter(Boolean));
    return (accounts || []).filter((a) => NO_OVERDRAFT.includes(a.type) && touched.has(a.id) && after[a.id] < -0.004 && after[a.id] < before[a.id] - 0.004)
      .map((a) => ({ id: a.id, name: a.name, balance: r2(before[a.id]), after: r2(after[a.id]) }));
  }
  function negativeLiquid(accounts, txns) {
    const b = accountBalances(accounts, txns || []);
    return (accounts || []).filter((a) => NO_OVERDRAFT.includes(a.type) && !a.archived && b[a.id] < -0.004).map((a) => ({ id: a.id, name: a.name, balance: r2(b[a.id]) }));
  }

  // ---------- net worth history, rebuilt from transactions ----------
  function netWorthHistory(state, asOf, months) {
    const out = [];
    const end0 = toDate(asOf);
    for (let i = months - 1; i >= 0; i--) {
      const firstNext = new Date(end0.getFullYear(), end0.getMonth() - i + 1, 1);
      const end = i === 0 ? end0 : new Date(firstNext.getTime() - DAY);
      const e = iso(end);
      const st = {
        accounts: state.accounts || [],
        transactions: (state.transactions || []).filter((t) => !t.date || t.date <= e),
        investments: (state.investments || []).filter((x) => !x.start_date || x.start_date <= e),
        ledger: (state.ledger || []).filter((x) => !x.date || x.date <= e),
        recurring: [], card_bills: [],
      };
      const s = summary(st, e);
      out.push({ month: monthKey(end), assets: s.assets, obligations: s.obligations, net: s.netWorth, liquid: s.liquid });
    }
    return out;
  }

  // ---------- goals: cash put aside + current value of linked investments ----------
  function goalProgress(goal, investments, asOf) {
    const ids = String(goal.investment_ids || '').split(',').map((x) => x.trim()).filter(Boolean);
    const linked = (investments || []).filter((i) => ids.includes(i.id));
    const invested = r2(linked.reduce((a, i) => a + investmentValue(i, asOf), 0));
    const cash = num(goal.saved);
    return { cash, invested, linked, total: r2(cash + invested), pct: num(goal.target) ? (cash + invested) / num(goal.target) : 0 };
  }

  // ---------- smart insights ----------
  function insights(state, asOf, fmt) {
    fmt = fmt || ((x) => String(r2(x)));
    const today = toDate(asOf), day = today.getDate(), mk = monthKey(today);
    const prevMk = monthKey(addMonths(new Date(today.getFullYear(), today.getMonth(), 1), -1));
    const daysIn = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    const txns = state.transactions || [];
    const spendUpTo = (m, d) => txns.reduce((s, t) => {
      if (monthKey(t.date) !== m || toDate(t.date).getDate() > d) return s;
      return s + (t.type === 'Expense' ? num(t.amount) : t.type === 'Refund' ? -num(t.amount) : 0);
    }, 0);
    const out = [];
    const cur = monthFlows(txns, mk), prev = monthFlows(txns, prevMk);
    const soFar = spendUpTo(mk, day), prevSoFar = spendUpTo(prevMk, day);
    if (soFar > 0 && prevSoFar > 0) {
      const ch = (soFar - prevSoFar) / prevSoFar;
      if (Math.abs(ch) >= 0.1) out.push({ key: 'pace', tone: ch > 0 ? 'warn' : 'good', weight: ch > 0 ? 3 : 2, title: ch > 0 ? 'Spending faster than last month' : 'Spending slower than last month',
        value: (ch > 0 ? '+' : '') + Math.round(ch * 100) + '%', body: `${fmt(soFar)} so far this month vs ${fmt(prevSoFar)} by day ${day} last month.`, money: [soFar, prevSoFar] });
    }
    if (day >= 5 && soFar > 0) {
      const forecast = r2(soFar / day * daysIn);
      const limit = (state.budgets || []).reduce((s, b) => s + num(b.monthly_limit), 0);
      const vs = limit || prev.expense;
      out.push({ key: 'forecast', tone: vs && forecast > vs * 1.05 ? 'bad' : 'info', weight: vs && forecast > vs * 1.05 ? 4 : 1, title: 'Month-end forecast', value: forecast, isMoney: true,
        body: vs ? `At this pace you'll spend about this much by ${daysIn} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][today.getMonth()]}, ${forecast > vs ? 'above' : 'within'} your ${limit ? 'total budget' : 'spending last month'} of ${fmt(vs)}.` : 'At your current daily pace.', ref: vs });
    }
    const cats = Object.entries(cur.byCategory).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    if (cats.length) {
      const [c, v] = cats[0], pv = prev.byCategory[c] || 0;
      out.push({ key: 'topcat', tone: 'info', weight: 1, title: `Most spent on ${c}`, value: v, isMoney: true,
        body: cur.expense ? `${Math.round(v / cur.expense * 100)}% of this month's spending${pv ? `, ${v > pv ? 'up' : 'down'} from ${fmt(pv)} last month` : ''}.` : '' });
    }
    // unusual spend: more than 3× the typical expense of the last 90 days
    const from90 = iso(new Date(today.getTime() - 90 * DAY));
    const recent = txns.filter((t) => t.type === 'Expense' && t.date >= from90 && t.date <= iso(today)).map((t) => num(t.amount)).sort((a, b) => a - b);
    if (recent.length >= 8) {
      const median = recent[Math.floor(recent.length / 2)];
      const big = txns.filter((t) => t.type === 'Expense' && monthKey(t.date) === mk && num(t.amount) > Math.max(median * 3, 2000)).sort((a, b) => num(b.amount) - num(a.amount))[0];
      if (big) out.push({ key: 'unusual', tone: 'warn', weight: 2, title: 'Unusually large spend', value: num(big.amount), isMoney: true, body: `${big.description || 'An expense'} on ${toDate(big.date).getDate()} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][toDate(big.date).getMonth()]}, about ${Math.round(num(big.amount) / median)}× your usual spend.` });
    }
    // emergency runway
    const s = summary(state, asOf);
    const tr = trend(txns, mk, 4).slice(0, 3).filter((m) => m.expense > 0);
    const avg = tr.length ? tr.reduce((a, m) => a + m.expense, 0) / tr.length : 0;
    if (avg > 0) {
      const months = s.liquid / avg;
      out.push({ key: 'runway', tone: months < 1 ? 'bad' : months < 3 ? 'warn' : 'good', weight: months < 1 ? 4 : months < 3 ? 2 : 1, title: 'Emergency cushion', value: months < 0 ? '0' : months.toFixed(1) + ' mo',
        body: `Your bank, cash and wallets cover ${months < 0 ? 'no' : months.toFixed(1)} month${months.toFixed(1) === '1.0' ? '' : 's'} of spending. 3–6 months is a healthy target.` });
    }
    // subscriptions per year
    const subs = (state.recurring || []).filter((r) => r.kind !== 'EMI' && recurringView(r, asOf).status === 'Active');
    if (subs.length) {
      const yearly = r2(subs.reduce((a, r) => a + num(r.amount) * (12 / (FREQ_MONTHS[r.frequency || 'Monthly'] || 1)), 0));
      out.push({ key: 'subs', tone: 'info', weight: 1, title: `${subs.length} subscription${subs.length === 1 ? '' : 's'}`, value: yearly, isMoney: true, body: 'What your subscriptions cost in a year. Cancel the ones you don’t use.' });
    }
    // credit utilisation
    if (s.credit.totalLimit) {
      const u = s.credit.overallUtilisation;
      out.push({ key: 'util', tone: u > 0.5 ? 'bad' : u > 0.3 ? 'warn' : 'good', weight: u > 0.5 ? 3 : u > 0.3 ? 2 : 0, title: 'Card limit used', value: Math.round(u * 100) + '%',
        body: u > 0.3 ? 'Above 30% can pull your credit score down. Paying cards early helps.' : 'Under 30%, which is good for your credit score.' });
    }
    // savings rate
    if (cur.income > 0) {
      const rate = cur.saved / cur.income;
      out.push({ key: 'save', tone: rate >= 0.2 ? 'good' : rate >= 0 ? 'warn' : 'bad', weight: rate < 0 ? 3 : 1, title: 'Saving rate this month', value: Math.round(rate * 100) + '%',
        body: rate >= 0.2 ? 'At or above the 20% many planners suggest.' : rate >= 0 ? 'Below 20%. Small cuts in your top category add up.' : 'You’ve spent more than you earned this month.' });
    }
    // no-spend days
    const spentDays = new Set(txns.filter((t) => t.type === 'Expense' && monthKey(t.date) === mk).map((t) => t.date));
    const free = day - spentDays.size;
    if (day >= 7) out.push({ key: 'nospend', tone: free >= day / 3 ? 'good' : 'info', weight: 0, title: 'No-spend days', value: String(free), body: `Days this month with no spending, out of ${day}.` });
    // due soon
    const up = upcoming(state, asOf, 7);
    if (up.length) out.push({ key: 'due', tone: up.some((u) => u.overdue) ? 'bad' : 'warn', weight: up.some((u) => u.overdue) ? 5 : 2, title: `${up.length} payment${up.length === 1 ? '' : 's'} in 7 days`, value: r2(up.reduce((a, u) => a + (u.amount || 0), 0)), isMoney: true,
      body: up.slice(0, 3).map((u) => u.name).join(', ') + (up.length > 3 ? '…' : '') });
    // FD maturing soon
    for (const inv of state.investments || []) {
      if (!inv.maturity_date) continue;
      const d = daysBetween(asOf, inv.maturity_date);
      if (d >= 0 && d <= 60) out.push({ key: 'fd' + inv.id, tone: 'info', weight: 2, title: `${inv.name} matures in ${d} days`, value: fdMaturityValue(inv) || num(inv.invested), isMoney: true, body: 'Decide whether to renew it or move the money.' });
    }
    return out.sort((a, b) => b.weight - a.weight);
  }

  // ---------- balance sheet ----------
  function summary(state, asOf) {
    const { accounts = [], transactions = [], investments = [], ledger = [], recurring = [], card_bills = [] } = state;
    const live = accounts.filter((a) => !a.archived);
    const bal = accountBalances(accounts, transactions);
    const sumType = (types) => r2(live.filter((a) => types.includes(a.type)).reduce((s, a) => s + bal[a.id], 0));
    const bank = sumType(['Bank']);
    const cash = sumType(['Cash', 'Wallet']);
    const invested = r2(investments.reduce((s, i) => s + investmentValue(i, asOf), 0));
    const people = ledgerByPerson(ledger);
    const receivable = r2(people.filter((p) => p.net > 0).reduce((s, p) => s + p.net, 0));
    const payable = r2(people.filter((p) => p.net < 0).reduce((s, p) => s - p.net, 0));
    const credit = creditView(live, bal);
    const cardOutstanding = sumType(['Credit']);
    const loans = sumType(['Loan']);
    const liquid = r2(bank + cash);
    const assets = r2(liquid + invested + receivable);
    const obligations = r2(cardOutstanding + loans + payable);
    const monthlyCommitments = r2(recurring.map((r) => recurringView(r, asOf)).filter((v) => !v.ended && v.monthly).reduce((s, v) => s + v.monthly, 0));
    const pendingBills = r2(card_bills.map((b) => billView(b, asOf)).filter((v) => v.status !== 'Paid' && v.pending).reduce((s, v) => s + v.pending, 0));
    return {
      balances: bal, bank, cash, liquid, invested, receivable, payable, cardOutstanding, loans, credit,
      assets, obligations, netWorth: r2(assets - obligations), liquidityGap: r2(liquid - obligations),
      people, monthlyCommitments, pendingBills,
    };
  }

  // Upcoming money going out in the next N days: card bills + EMIs/subscriptions.
  function upcoming(state, asOf, days) {
    const today = toDate(asOf), limit = new Date(today.getTime() + days * DAY);
    const items = [];
    for (const b of state.card_bills || []) {
      const v = billView(b, asOf);
      if (v.status === 'Paid' || v.status === 'Add statement' || !b.due_date) continue;
      const due = toDate(b.due_date);
      if (due <= limit) items.push({ kind: 'Card bill', name: (state.accounts.find((a) => a.id === b.account_id) || {}).name || 'Card', date: iso(due), amount: v.pending, overdue: due < today });
    }
    for (const r of state.recurring || []) {
      const v = recurringView(r, asOf);
      if (v.next && toDate(v.next) <= limit) items.push({ kind: r.kind, name: r.name, date: v.next, amount: num(r.amount), overdue: false });
    }
    return items.sort((a, b) => a.date.localeCompare(b.date));
  }

  const Calc = { planBaseline, debtList, repaySchedule, repayPhases, goalBudget, overdrafts, negativeLiquid, NO_OVERDRAFT, netWorthHistory, insights, goalProgress, parseSplits, categoryParts, budgetViewRollover, groupOfCategory, rule503020, DEFAULT_GROUPS, payoffPlan, amortize, emiFor, cagr, xirr, portfolioXirr, allocation, fire,
    applyRules, parseDateLoose, parseBankMessage, parseBankMessages, matchAccountByLast4, parseOFX, TAX_SECTIONS, fyOf, taxSummary, dailySpend, cashFlow, convert,
    toDate, iso, monthKey, addMonths, monthsBetween, daysBetween, r2, num, accountBalances, creditView, investmentValue,
    fdMaturityValue, ledgerByPerson, billView, recurringView, monthFlows, trend, budgetView, topMerchants, spendByAccount, summary, upcoming, FREQ_MONTHS };
  if (typeof module !== 'undefined' && module.exports) module.exports = Calc; else root.Calc = Calc;
})(typeof window !== 'undefined' ? window : globalThis);
