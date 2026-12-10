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
  const LIABILITY_TYPES = ['Credit'];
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
      if (t.type === 'Expense') { expense += a; byCategory[t.category || 'Uncategorised'] = (byCategory[t.category || 'Uncategorised'] || 0) + a; }
      if (t.type === 'Refund') { expense -= a; byCategory[t.category || 'Uncategorised'] = (byCategory[t.category || 'Uncategorised'] || 0) - a; }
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
    const liquid = r2(bank + cash);
    const assets = r2(liquid + invested + receivable);
    const obligations = r2(cardOutstanding + payable);
    const monthlyCommitments = r2(recurring.map((r) => recurringView(r, asOf)).filter((v) => !v.ended && v.monthly).reduce((s, v) => s + v.monthly, 0));
    const pendingBills = r2(card_bills.map((b) => billView(b, asOf)).filter((v) => v.status !== 'Paid' && v.pending).reduce((s, v) => s + v.pending, 0));
    return {
      balances: bal, bank, cash, liquid, invested, receivable, payable, cardOutstanding, credit,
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

  const Calc = { toDate, iso, monthKey, addMonths, monthsBetween, daysBetween, r2, num, accountBalances, creditView, investmentValue,
    fdMaturityValue, ledgerByPerson, billView, recurringView, monthFlows, trend, budgetView, topMerchants, spendByAccount, summary, upcoming, FREQ_MONTHS };
  if (typeof module !== 'undefined' && module.exports) module.exports = Calc; else root.Calc = Calc;
})(typeof window !== 'undefined' ? window : globalThis);
