/* TallyUp — extra screens and tools: imports, debt planner, goals, planning & tax, budget methods, sharing, privacy, app lock. */
(function () {
  const T = window.TU;
  const { S, C, store, $, $$, esc, money, money0, pct, fdate, fmonth, acctName, live, acctOpts, catOpts, today, thisMonth, toast, fail, reload, render,
    openForm, head, main, empty, meter, chart, PALETTE, rupeeTick, tipMoney, download, csvCell, parseCSV, TX_TYPES, MONTHS } = T;
  T.views = T.views || {};
  T.after = T.after || {};
  const dlg = () => $('#dlg');
  const num = C.num;
  const insertAfter = (el, html) => el && el.insertAdjacentHTML('afterend', html);
  const append = (html) => $('#main').insertAdjacentHTML('beforeend', html);
  const addMonthsIso = (d, n) => C.iso(C.addMonths(C.toDate(d), n));
  const monthsFromNow = (n) => (n === null || n === undefined ? '—' : fmonth(C.monthKey(C.addMonths(new Date(), n))));
  const yrs = (m) => (m === null || m === undefined ? '—' : m < 12 ? `${m} month${m === 1 ? '' : 's'}` : `${Math.floor(m / 12)} yr${Math.floor(m / 12) === 1 ? '' : 's'}${m % 12 ? ` ${m % 12} mo` : ''}`);
  function modal(title, body, foot) {
    const d = dlg();
    d.innerHTML = `<form method="dialog" novalidate><div class="modal-head"><h2>${title}</h2><button type="button" class="x" aria-label="Close" data-close>×</button></div>
      <div class="modal-body">${body}<p class="hint err-line neg" aria-live="polite"></p></div><div class="modal-foot">${foot || '<span></span><button type="button" class="btn ghost" data-close>Close</button>'}</div></form>`;
    $$('[data-close]', d).forEach((b) => b.addEventListener('click', () => d.close()));
    if (!d.open) d.showModal();
    return d;
  }
  const errLine = (m) => { const e = $('.err-line', dlg()); if (e) e.textContent = m; };

  // =====================================================================
  // Needs attention (overview)
  // =====================================================================
  function attention() {
    const items = [];
    for (const n of C.negativeLiquid(S.data.accounts, S.data.transactions))
      items.push({ level: 'red', text: `${esc(n.name)} shows ${money(n.balance)}`, sub: 'A bank account can’t be below zero. An entry is probably on the wrong account.', href: '#/transactions?account=' + n.id });
    const s = C.summary(S.data, today());
    for (const b of C.budgetViewRollover(S.data.budgets || [], S.data.transactions, thisMonth()))
      if (num(b.monthly_limit) > 0 && b.used >= 0.75) items.push({ level: b.used >= 1 ? 'red' : b.used >= 0.9 ? 'amber' : '', text: `${esc(b.category)} budget is at ${pct(b.used)}`, sub: `${money(b.spent)} of ${money0(b.available)}`, href: '#/budget' });
    const seen = new Set();
    for (const a of live().filter((x) => x.type === 'Credit')) {
      const c = s.credit.cards[a.id]; if (!c || !c.limit) continue;
      const k = c.shared ? c.group : a.id; if (seen.has(k)) continue; seen.add(k);
      if (c.utilisation > 0.3) items.push({ level: c.utilisation > 0.7 ? 'red' : 'amber', text: `${esc(c.shared ? c.group : a.name)}: ${pct(c.utilisation)} of the limit used`, sub: 'Above 30% can lower your credit score', href: '#/debt' });
    }
    for (const b of S.data.card_bills || []) {
      const v = C.billView(b, today());
      if (v.status === 'Overdue') items.push({ level: 'red', text: `${esc(acctName(b.account_id))} bill is overdue`, sub: `${money(v.pending)} left to pay`, href: '#/bills' });
      else if (['Due', 'Minimum paid'].includes(v.status) && v.daysLeft !== null && v.daysLeft <= 5) items.push({ level: 'amber', text: `${esc(acctName(b.account_id))} bill due ${v.daysLeft === 0 ? 'today' : `in ${v.daysLeft} day${v.daysLeft === 1 ? '' : 's'}`}`, sub: `${money(v.pending)} to pay`, href: '#/bills' });
    }
    for (const r of S.data.recurring || [])
      if (r.price_changed_at && r.previous_amount !== null && num(r.amount) > num(r.previous_amount) && C.daysBetween(r.price_changed_at, today()) <= 30)
        items.push({ level: 'amber', text: `${esc(r.name)} price went up`, sub: `${money(r.previous_amount)} → ${money(r.amount)}`, href: '#/recurring' });
    for (const p of s.people) if (p.status === 'Overdue') items.push({ level: 'amber', text: `${esc(p.person)} is past the date to pay back`, sub: money(Math.abs(p.net)), href: '#/people' });
    return items;
  }
  T.attention = attention;
  T.after.dashboard = function () {
    const beam = $('.beam'); if (!beam) return;
    const items = attention();
    const goals = (S.data.goals || []).slice(0, 3);
    if (!items.length && !goals.length) return;
    insertAfter(beam, `<div class="grid-2" style="margin-bottom:24px">
      ${items.length ? `<section class="panel"><div class="panel-head"><h2>Needs attention</h2><span class="muted">${items.length}</span></div><div class="attn-list">${items.slice(0, 7).map((i) => `<a class="attn" href="${i.href}"><span class="dot ${i.level}"></span><span><span class="attn-t">${i.text}</span><span class="attn-s">${i.sub}</span></span></a>`).join('')}</div></section>` : '<section class="panel"><div class="panel-head"><h2>Needs attention</h2></div><p class="muted">Nothing right now. Budgets, card limits and bills are all fine.</p></section>'}
      <section class="panel"><div class="panel-head"><h2>Goals</h2><a href="#/goals">All goals</a></div>${goals.length ? `<div class="lines">${goals.map((g) => { const P = C.goalProgress(g, S.data.investments, today()); return `<div class="line"><div>${esc(g.name)}</div><div class="num" style="text-align:right">${money0(P.total)} <span class="muted">of ${money0(g.target)}</span></div>${meter(P.pct, 2, 2)}</div>`; }).join('')}</div>` : '<p class="muted">Set a goal, like an emergency fund or a trip, and track it here.</p><button class="btn ghost small" data-add="goals">Add goal</button>'}</section></div>`);
  };

  // =====================================================================
  // Imports: bank SMS, CSV and OFX statements, with a preview
  // =====================================================================
  T.openImport = function () {
    modal('Import transactions', `<div class="tabs" role="tablist"><button type="button" class="tab on" data-tab="sms" role="tab">Paste bank SMS</button><button type="button" class="tab" data-tab="file" role="tab">Statement file (CSV or OFX)</button></div>
      <div data-pane="sms"><p class="muted" style="margin-top:0">Copy one or more bank or card alert messages (UPI, card spends, credits) and paste them here. Leave a blank line between messages.</p>
        <textarea data-sms rows="7" style="width:100%" placeholder="Rs.450.00 debited from A/c XX1234 on 05-12-26 to VPA swiggy@icici…"></textarea></div>
      <div data-pane="file" hidden><p class="muted" style="margin-top:0">Download a statement from your bank's website as CSV or OFX/QFX and choose it here. Columns like Date, Narration, Withdrawal and Deposit are understood.</p>
        <input type="file" accept=".csv,.ofx,.qfx,text/csv" data-stmt></div>`,
      '<span></span><div class="row"><button type="button" class="btn ghost" data-close>Cancel</button><button type="button" class="btn" data-preview>Preview</button></div>');
    const d = dlg();
    $$('[data-tab]', d).forEach((b) => b.addEventListener('click', () => { $$('[data-tab]', d).forEach((x) => x.classList.toggle('on', x === b)); $$('[data-pane]', d).forEach((p) => (p.hidden = p.dataset.pane !== b.dataset.tab)); }));
    $('[data-preview]', d).addEventListener('click', async () => {
      try {
        const smsPane = !$('[data-pane="sms"]', d).hidden;
        let rows;
        if (smsPane) {
          rows = C.parseBankMessages($('[data-sms]', d).value).map((m) => ({ date: m.date || today(), description: m.description, type: m.type, amount: m.amount, account_id: C.matchAccountByLast4(S.data.accounts, m.last4), notes: m.channel + (m.last4 ? ' ••' + m.last4 : '') }));
          if (!rows.length) return errLine('No transactions found. Paste the full message, including the amount (Rs, INR or ₹).');
        } else {
          const f = $('[data-stmt]', d).files[0]; if (!f) return errLine('Choose a statement file first.');
          const text = await f.text();
          rows = /<STMTTRN>/i.test(text) ? C.parseOFX(text) : parseStatementCSV(text);
          if (!rows.length) return errLine('No transactions found in that file. Check that it has a date and an amount column.');
        }
        importPreview(rows);
      } catch (e) { errLine(e.message); }
    });
  };
  function parseStatementCSV(text) {
    const rows = parseCSV(text);
    let hi = rows.findIndex((r) => r.some((c) => /date/i.test(c)) && r.some((c) => /amount|debit|credit|withdrawal|deposit/i.test(c)));
    if (hi < 0) hi = 0;
    const hdr = rows[hi].map((h) => h.trim().toLowerCase());
    const find = (re) => hdr.findIndex((h) => re.test(h));
    const iDate = find(/date/), iDesc = find(/description|narration|particular|details|remarks|merchant|payee|name/), iAmt = find(/^amount|amount \(|amt/),
      iDr = find(/debit|withdrawal|^dr\b|paid out/), iCr = find(/credit|deposit|^cr\b|paid in/), iType = find(/^type$/), iCat = find(/category/), iFrom = find(/from_account|account/), iTo = find(/to_account/), iNotes = find(/notes/);
    const n = (x) => { const v = parseFloat(String(x || '').replace(/[₹,\s]|INR|Rs\.?/gi, '')); return isNaN(v) ? 0 : v; };
    const byName = {}; (S.data.accounts || []).forEach((a) => (byName[a.name.toLowerCase()] = a.id));
    const out = [];
    for (const r of rows.slice(hi + 1)) {
      const date = C.parseDateLoose(r[iDate] || ''); if (!date) continue;
      let amount = 0, type = 'Expense';
      if (iDr >= 0 || iCr >= 0) { const dr = n(r[iDr]), cr = n(r[iCr]); if (dr) { amount = Math.abs(dr); type = 'Expense'; } else if (cr) { amount = Math.abs(cr); type = 'Income'; } }
      else if (iAmt >= 0) { const a = n(r[iAmt]); amount = Math.abs(a); type = a < 0 ? 'Expense' : 'Expense'; if (iType >= 0 && TX_TYPES.includes((r[iType] || '').trim())) type = r[iType].trim(); else if (a > 0 && /cr/i.test(r.join(' '))) type = 'Income'; }
      if (!amount) continue;
      if (iType >= 0 && TX_TYPES.includes((r[iType] || '').trim())) type = r[iType].trim();
      out.push({ date, description: (r[iDesc] || 'Imported').trim(), type, amount, category: iCat >= 0 ? (r[iCat] || '').trim() || null : null,
        account_id: byName[String(r[iFrom] || '').toLowerCase()] || null, to_account_id: iTo >= 0 ? byName[String(r[iTo] || '').toLowerCase()] || null : null, notes: iNotes >= 0 ? r[iNotes] || null : null });
    }
    return out;
  }
  function importPreview(rows) {
    const existing = new Set((S.data.transactions || []).map((t) => `${t.date}|${C.r2(t.amount)}|${t.from_account_id || t.to_account_id || ''}`));
    rows.forEach((r) => {
      const hit = C.applyRules(S.data.rules, r);
      if (hit) { r.category = r.category || hit.category; r.tags = hit.tags || null; if (hit.type) r.type = hit.type; }
      r.include = true;
    });
    const accts = acctOpts();
    const cats = (t) => catOpts(t === 'Income' ? 'income' : 'expense');
    let drawing = false;
    const draw = () => { if (drawing) return; drawing = true; try { drawInner(); } finally { drawing = false; } };
    const drawInner = () => {
      rows.forEach((r) => { r.dupe = existing.has(`${r.date}|${C.r2(r.amount)}|${r.account_id || ''}`); });
      modal(`Check ${rows.length} transaction${rows.length === 1 ? '' : 's'}`, `<div class="row" style="margin-bottom:12px"><label class="f" style="flex:1">Account for rows without one<select data-all-acct><option value="">Choose…</option>${accts.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select></label></div>
        <div class="table-wrap"><table class="ledger import-table"><thead><tr><th></th><th>Date</th><th>Description</th><th>Type</th><th>Category</th><th>Account</th><th class="amt">Amount</th></tr></thead><tbody>
        ${rows.map((r, i) => `<tr><td><input type="checkbox" data-inc="${i}" ${r.include && !r.dupe ? 'checked' : ''} aria-label="Import this row"></td><td style="white-space:nowrap">${fdate(r.date)}</td>
          <td>${esc(r.description)}${r.dupe ? ' <span class="tag amber">Possible duplicate</span>' : ''}${r.tags ? ` <span class="tag">#${esc(r.tags)}</span>` : ''}</td>
          <td><select data-type="${i}">${['Expense', 'Income', 'Refund', 'Transfer', 'Card Bill Payment', 'Investment'].map((t) => `<option ${t === r.type ? 'selected' : ''}>${t}</option>`).join('')}</select></td>
          <td><select data-cat="${i}"><option value="">—</option>${cats(r.type).map(([v]) => `<option ${v === r.category ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></td>
          <td><select data-acct="${i}"><option value="">Choose…</option>${accts.map(([v, t]) => `<option value="${esc(v)}" ${v === r.account_id ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></td>
          <td class="amt ${r.type === 'Income' || r.type === 'Refund' ? 'pos' : ''}">${money(r.amount)}</td></tr>`).join('')}</tbody></table></div>`,
        '<span class="hint">Rows marked as possible duplicates are left unticked.</span><div class="row"><button type="button" class="btn ghost" data-close>Cancel</button><button type="button" class="btn" data-do-import>Import ticked rows</button></div>');
      const d = dlg();
      $('[data-all-acct]', d).addEventListener('change', (e) => { rows.forEach((r) => { if (!r.account_id) r.account_id = e.target.value || null; }); draw(); });
      $$('[data-inc]', d).forEach((x) => x.addEventListener('change', () => (rows[+x.dataset.inc].include = x.checked)));
      $$('[data-type]', d).forEach((x) => x.addEventListener('change', () => { rows[+x.dataset.type].type = x.value; draw(); }));
      $$('[data-cat]', d).forEach((x) => x.addEventListener('change', () => (rows[+x.dataset.cat].category = x.value || null)));
      $$('[data-acct]', d).forEach((x) => x.addEventListener('change', () => { rows[+x.dataset.acct].account_id = x.value || null; }));
      $('[data-do-import]', d).addEventListener('click', async () => {
        $$('[data-inc]', d).forEach((x) => (rows[+x.dataset.inc].include = x.checked));
        const pick = rows.filter((r) => r.include);
        if (!pick.length) return errLine('Tick at least one row.');
        const out = pick.map((r) => {
          const inbound = ['Income', 'Refund'].includes(r.type);
          return { date: r.date, description: r.description, type: r.type, category: ['Transfer', 'Card Bill Payment'].includes(r.type) ? 'Transfer / Payment' : r.category, amount: r.amount, notes: r.notes || null, tags: r.tags || null,
            from_account_id: inbound ? null : r.account_id || null, to_account_id: inbound ? r.account_id || null : r.to_account_id || null };
        });
        const bad = C.overdrafts(S.data.accounts, S.data.transactions, out, []);
        if (bad.length) return errLine(`${bad[0].name} would end at ${money(bad[0].after)}. A bank account, cash or wallet can't go below zero. Untick some rows, add the missing income, or pick another account.`);
        const btn = $('[data-do-import]', d); btn.disabled = true; btn.textContent = 'Importing…';
        try {
          const n = store.bulkInsert ? await store.bulkInsert('transactions', out) : (await Promise.all(out.map((r) => store.insert('transactions', r)))).length;
          d.close(); toast(`Imported ${n} transaction${n === 1 ? '' : 's'}`); reload();
        } catch (e) { btn.disabled = false; btn.textContent = 'Import ticked rows'; errLine(e.message); }
      });
    };
    draw();
  }

  // =====================================================================
  // Debt & loans
  // =====================================================================
  T.views.debt = function () {
    const s = C.summary(S.data, today());
    const accts = live().filter((a) => ['Credit', 'Loan'].includes(a.type));
    const debts = accts.filter((a) => s.balances[a.id] > 0.5).map((a) => {
      const bal = s.balances[a.id];
      const rate = num(a.interest_rate) || (a.type === 'Credit' ? 0.42 : 0.1);
      const min = num(a.min_payment) || (a.type === 'Credit' ? Math.max(200, C.r2(bal * 0.05)) : C.r2(bal * 0.02));
      return { id: a.id, name: a.name, type: a.type, balance: bal, rate, min, assumedRate: !num(a.interest_rate), assumedMin: !num(a.min_payment) };
    });
    const extra = S.debtExtra ?? 0;
    const sb = C.payoffPlan(debts, extra, 'snowball'), av = C.payoffPlan(debts, extra, 'avalanche');
    const total = debts.reduce((a, d) => a + d.balance, 0);
    const best = !debts.length || (sb.stuck && av.stuck) ? null : sb.stuck ? 'avalanche' : av.stuck ? 'snowball' : av.interest < sb.interest - 1 ? 'avalanche' : sb.interest < av.interest - 1 ? 'snowball' : null;
    const planCell = (p) => (p.stuck ? '<span class="neg">Never, at these payments</span>' : `${yrs(p.months)} <span class="sub">Debt-free by ${monthsFromNow(p.months)}</span>`);
    const loans = accts.filter((a) => a.type === 'Loan');
    const seen = new Set(); const util = [];
    for (const a of accts.filter((x) => x.type === 'Credit')) { const c = s.credit.cards[a.id]; if (!c || !c.limit) continue; const k = c.shared ? c.group : a.id; if (seen.has(k)) continue; seen.add(k); util.push({ name: c.shared ? c.group : a.name, ...c }); }
    main(head('Debt & loans', debts.length ? `You owe ${money0(total)} across ${debts.length} card${debts.length === 1 ? '' : 's'} and loan${debts.length === 1 ? '' : 's'}.` : 'No card or loan balances right now.', '<a class="btn ghost" href="#/planner?tab=repay">Make a repayment plan</a><button class="btn" data-add="accounts">Add loan or card</button>') + `
      ${debts.length ? `<section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Payoff plan</h2><span class="muted">Minimum payments ${money0(debts.reduce((a, d) => a + d.min, 0))} a month</span></div>
        <div class="row" style="margin-bottom:14px"><label class="f" style="max-width:260px">Extra you can pay each month<input type="number" min="0" step="500" value="${extra || ''}" placeholder="0" data-extra></label>
          <p class="muted" style="margin:18px 0 0;max-width:60ch">Snowball clears the smallest balance first for quick wins. Avalanche clears the highest interest rate first and usually costs less.${!best && !sb.stuck ? ' With these numbers both cost the same.' : ''}</p></div>
        <div class="table-wrap"><table class="ledger"><thead><tr><th>Method</th><th>Time to clear everything</th><th class="amt">Interest you'll pay</th><th>Order</th></tr></thead><tbody>
          <tr${best === 'snowball' ? ' class="best"' : ''}><td><b>Snowball</b>${best === 'snowball' ? ' <span class="tag green">Cheaper</span>' : ''}</td><td>${planCell(sb)}</td><td class="amt">${sb.stuck ? '—' : money0(sb.interest)}</td><td>${sb.order.map(esc).join(' → ') || '—'}</td></tr>
          <tr${best === 'avalanche' ? ' class="best"' : ''}><td><b>Avalanche</b>${best === 'avalanche' ? ' <span class="tag green">Cheaper</span>' : ''}</td><td>${planCell(av)}</td><td class="amt">${av.stuck ? '—' : money0(av.interest)}</td><td>${av.order.map(esc).join(' → ') || '—'}</td></tr>
        </tbody></table></div>
        ${!sb.stuck || !av.stuck ? `<div class="chart" style="margin-top:16px"><canvas id="ch-payoff" role="img" aria-label="Total debt over time for both methods"></canvas></div>` : ''}
        <h3 style="margin:18px 0 6px">What the plan uses</h3>
        <table class="ledger"><thead><tr><th>Debt</th><th class="amt">Balance</th><th class="amt">Interest</th><th class="amt">Minimum a month</th></tr></thead><tbody>
          ${debts.map((d) => `<tr class="clickable" data-edit="accounts:${d.id}"><td>${esc(d.name)}<span class="sub">${d.type === 'Loan' ? 'Loan' : 'Credit card'}</span></td><td class="amt">${money(d.balance)}</td>
            <td class="amt">${(d.rate * 100).toFixed(1)}%${d.assumedRate ? '<span class="sub">assumed, click to set</span>' : ''}</td><td class="amt">${money(d.min)}${d.assumedMin ? '<span class="sub">assumed, click to set</span>' : ''}</td></tr>`).join('')}
        </tbody></table></section>` : empty('Nothing owed on cards or loans. Add a loan as an account of type “Loan” to plan its payoff.', 'Add loan', 'accounts')}
      ${util.length ? `<section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Card limit used</h2><span class="muted">Keep each card under 30%</span></div><div class="lines">
        ${util.map((u) => `<div class="line"><div><b>${esc(u.name)}</b>${u.utilisation > 0.3 ? ` <span class="tag ${u.utilisation > 0.7 ? 'red' : 'amber'}">Over 30%</span>` : ''}</div><div class="num" style="text-align:right">${pct(u.utilisation)} <span class="muted">${money0(u.groupUsed)} of ${money0(u.limit)}</span></div>${meter(u.utilisation, 0.3, 0.7)}</div>`).join('')}</div></section>` : ''}
      <section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Loans and prepayment</h2></div>
        ${loans.length ? loans.map(loanBlock).join('') : '<p class="muted">Add your home, car or personal loan as an account of type “Loan” with its interest rate and EMI to see the remaining schedule and how much prepaying saves.</p>'}</section>
      <section class="panel"><div class="panel-head"><h2>EMI calculator</h2><span class="muted">For a new loan</span></div>
        <div class="form-grid" style="grid-template-columns:repeat(3,1fr)"><label class="f">Loan amount<input type="number" data-ec="p" value="${S.ec ? S.ec.p : 1000000}"></label>
        <label class="f">Interest (% a year)<input type="number" step="0.05" data-ec="r" value="${S.ec ? S.ec.r : 9}"></label><label class="f">Years<input type="number" data-ec="y" value="${S.ec ? S.ec.y : 20}"></label></div>
        <p data-ec-out style="margin:14px 0 0"></p></section>`);
    const ex = $('[data-extra]'); if (ex) ex.addEventListener('change', () => { S.debtExtra = num(ex.value); render(); });
    if ($('#ch-payoff')) {
      const n = Math.max(sb.series.length, av.series.length);
      chart('ch-payoff', { type: 'line', data: { labels: Array.from({ length: n }, (_, i) => (i % 3 === 0 ? monthsFromNow(i) : '')), datasets: [
        { label: 'Snowball', data: sb.series, borderColor: '#E3B55B', backgroundColor: '#E3B55B', pointRadius: 0, tension: 0.2 },
        { label: 'Avalanche', data: av.series, borderColor: '#F4F1EA', backgroundColor: '#F4F1EA', pointRadius: 0, tension: 0.2 }] },
        options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom' }, tooltip: tipMoney }, scales: { y: { ticks: { callback: rupeeTick } }, x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 0 } } } } });
    }
    $$('[data-prepay]').forEach((el) => el.addEventListener('change', () => { S.prepay = S.prepay || {}; const [id, k] = el.dataset.prepay.split(':'); S.prepay[id] = { ...(S.prepay[id] || {}), [k]: num(el.value) }; render(); }));
    const ecOut = () => { const p = num($('[data-ec="p"]').value), r = num($('[data-ec="r"]').value) / 100, y = num($('[data-ec="y"]').value); S.ec = { p, r: r * 100, y };
      const e = C.emiFor(p, r, y * 12); $('[data-ec-out]').innerHTML = e ? `EMI <b class="num">${money(e)}</b> a month. Total interest <b class="num">${money0(e * y * 12 - p)}</b>, total paid <b class="num">${money0(e * y * 12)}</b>.` : ''; };
    $$('[data-ec]').forEach((el) => el.addEventListener('input', ecOut)); ecOut();
  };
  function loanBlock(a) {
    const s = C.summary(S.data, today());
    const bal = s.balances[a.id], rate = num(a.interest_rate), emi = num(a.min_payment);
    if (!(bal > 0)) return `<div class="loan"><h3>${esc(a.name)}</h3><p class="muted">Fully repaid.</p></div>`;
    if (!rate || !emi) return `<div class="loan"><h3>${esc(a.name)}</h3><p class="muted">Add the interest rate and EMI to this loan to see its schedule. <button class="link" data-edit="accounts:${a.id}">Edit loan</button></p></div>`;
    const base = C.amortize(bal, rate, emi, 0, 0);
    const pp = (S.prepay && S.prepay[a.id]) || {};
    const withPp = C.amortize(bal, rate, emi, pp.lump || 0, pp.extra || 0);
    if (base.neverEnds) return `<div class="loan"><h3>${esc(a.name)}</h3><p class="neg">The EMI of ${money(emi)} doesn’t cover the monthly interest, so this loan would never end. Check the EMI and rate.</p></div>`;
    const saved = (pp.lump || pp.extra) && !withPp.neverEnds ? { months: base.months - withPp.months, interest: base.interest - withPp.interest } : null;
    return `<div class="loan"><div class="panel-head"><h3>${esc(a.name)}</h3><button class="link" data-edit="accounts:${a.id}">Edit</button></div>
      <div class="figs mini-figs"><div class="fig"><div class="fig-label">Outstanding</div><div class="fig-value">${money0(bal)}</div></div><div class="fig"><div class="fig-label">EMI</div><div class="fig-value">${money0(emi)}</div><div class="fig-note">${(rate * 100).toFixed(2)}% a year</div></div>
        <div class="fig"><div class="fig-label">Months left</div><div class="fig-value">${base.months}</div><div class="fig-note">Ends ${monthsFromNow(base.months)}</div></div><div class="fig"><div class="fig-label">Interest still to pay</div><div class="fig-value">${money0(base.interest)}</div></div></div>
      <div class="row" style="margin:14px 0 6px"><label class="f">Prepay now (lump sum)<input type="number" min="0" step="10000" data-prepay="${a.id}:lump" value="${pp.lump || ''}" placeholder="0"></label>
        <label class="f">Extra every month<input type="number" min="0" step="1000" data-prepay="${a.id}:extra" value="${pp.extra || ''}" placeholder="0"></label>
        ${saved ? `<p class="pos" style="margin:18px 0 0">You'd finish ${yrs(saved.months)} sooner and save <b>${money0(saved.interest)}</b> in interest.</p>` : '<p class="muted" style="margin:18px 0 0">Try a prepayment to see how much interest it saves.</p>'}</div>
      <details><summary>Next 12 months</summary><table class="ledger"><thead><tr><th>Month</th><th class="amt">Principal</th><th class="amt">Interest</th><th class="amt">Balance after</th></tr></thead><tbody>
        ${(saved ? withPp : base).rows.slice(0, 12).map((r) => `<tr><td>${monthsFromNow(r.month)}</td><td class="amt">${money(r.principal)}</td><td class="amt">${money(r.interest)}</td><td class="amt">${money(r.balance)}</td></tr>`).join('')}</tbody></table></details></div>`;
  }

  // =====================================================================
  // Goals
  // =====================================================================
  T.views.goals = function () {
    const goals = S.data.goals || [];
    const prog = (g) => C.goalProgress(g, S.data.investments, today());
    const tot = goals.reduce((a, g) => a + num(g.target), 0), sav = goals.reduce((a, g) => a + prog(g).total, 0);
    main(head('Goals', goals.length ? `${money0(sav)} saved towards ${money0(tot)} across ${goals.length} goal${goals.length === 1 ? '' : 's'}.` : 'Save for the things that matter: an emergency fund, a trip, a down payment.', '<a class="btn ghost" href="#/planner?tab=goal">Plan a budget for a goal</a><button class="btn" data-add="goals">Add goal</button>') +
      (goals.length ? `<div class="goal-grid">${goals.map((g) => {
        const P = prog(g);
        const left = Math.max(0, num(g.target) - P.total), done = left <= 0;
        const months = g.target_date ? Math.max(1, C.monthsBetween(new Date(), g.target_date) + 1) : null;
        const perMonth = months && !done ? C.r2(left / months) : null;
        const late = g.target_date && g.target_date < today() && !done;
        return `<section class="panel goal"><div class="panel-head"><h2>${esc(g.name)}</h2>${done ? '<span class="tag green">Reached</span>' : late ? '<span class="tag red">Past date</span>' : ''}</div>
          <div class="goal-amt"><span class="fig-value">${money0(P.total)}</span><span class="muted"> of ${money0(g.target)}</span></div>${meter(P.pct, 2, 2)}
          ${P.linked.length ? `<ul class="goal-parts">${P.cash ? `<li><span>Cash put aside</span><span class="num">${money0(P.cash)}</span></li>` : ''}${P.linked.map((i) => `<li><span>${esc(i.name)} <span class="muted">${esc(i.type)}</span></span><span class="num">${money0(C.investmentValue(i, today()))}</span></li>`).join('')}</ul>` : ''}
          <p class="muted" style="margin:12px 0 0">${done ? 'Goal reached. Well done.' : perMonth ? `Save <b class="num">${money0(perMonth)}</b> a month to reach it by ${fdate(g.target_date)}.` : `${money0(left)} to go. Add a target date to see how much to save each month.`}${g.account_id ? `<br>Kept in ${esc(acctName(g.account_id))}` : ''}</p>
          <div class="row" style="margin-top:14px"><button class="btn small" data-goal-add="${g.id}">Add cash</button><button class="btn ghost small" data-edit="goals:${g.id}">Edit</button></div></section>`;
      }).join('')}</div>` : empty('No goals yet. Add one and Tally Up tells you how much to set aside each month.', 'Add goal', 'goals')));
    $$('[data-goal-add]').forEach((b) => b.addEventListener('click', () => {
      const g = goals.find((x) => x.id === b.dataset.goalAdd);
      modal(`Add cash to ${esc(g.name)}`, `<label class="f">Amount<input type="number" min="0" step="any" data-amt autofocus></label><p class="hint">Cash you've put aside for this goal. Use a minus sign to take money out. To count an FD, fund or jewellery, edit the goal and link the investment.</p>`,
        '<span></span><div class="row"><button type="button" class="btn ghost" data-close>Cancel</button><button type="button" class="btn" data-save>Save</button></div>');
      const d = dlg(); $('[data-amt]', d).focus();
      const save = async () => { const a = num($('[data-amt]', d).value); if (!a) return errLine('Enter an amount.'); try { await store.update('goals', g.id, { saved: C.r2(num(g.saved) + a) }); d.close(); toast('Goal updated'); reload(); } catch (e) { errLine(e.message); } };
      $('[data-save]', d).addEventListener('click', save); $('[data-amt]', d).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
    }));
  };

  // =====================================================================
  // Budget: limits with rollover, zero-based, 50/30/20
  // =====================================================================
  T.views.budget = function () {
    const mk = S.month || thisMonth();
    let mode = 'limits'; try { mode = localStorage.getItem('tu-budget-mode') || 'limits'; } catch (e) { /* */ }
    const bv = C.budgetViewRollover(S.data.budgets || [], S.data.transactions, mk);
    const flows = C.monthFlows(S.data.transactions, mk);
    const budgeted = new Set(bv.map((b) => b.category));
    const names = [...new Set(catOpts('expense').map((c) => c[0]).concat(Object.keys(flows.byCategory)))];
    const extra = names.filter((c) => !budgeted.has(c)).map((c) => ({ category: c, spent: flows.byCategory[c] || 0, monthly_limit: 0, available: 0, carry: 0, used: null, isCat: catOpts('expense').some((x) => x[0] === c) }));
    const rows = bv.concat(extra).sort((a, b) => (num(b.monthly_limit) > 0) - (num(a.monthly_limit) > 0) || b.spent - a.spent);
    const lim = bv.reduce((s, b) => s + num(b.monthly_limit), 0);
    const tabs = [['limits', 'Category limits'], ['zero', 'Zero-based'], ['503020', '50/30/20']];
    const alerts = bv.filter((b) => num(b.monthly_limit) > 0 && b.used >= 0.75);
    const limitInput = (b) => (b.id || b.isCat ? `<input type="number" step="any" min="0" value="${num(b.monthly_limit) || ''}" placeholder="No limit" ${b.id ? `data-budget="${b.id}"` : `data-newbudget="${esc(b.category)}"`} aria-label="Limit for ${esc(b.category)}" style="width:120px;text-align:right">` : '<span class="muted">Not a category</span>');
    let body = '';
    if (mode === 'limits') {
      body = `${alerts.length ? `<div class="banner" style="margin-bottom:16px">${alerts.map((b) => `<b>${esc(b.category)}</b> is at ${pct(b.used)}`).join(' · ')}</div>` : ''}
      <div class="panel" style="padding:4px 8px"><div class="table-wrap"><table class="ledger"><thead><tr><th>Category</th><th class="amt">Monthly limit</th><th>Roll over</th><th class="amt">Carried in</th><th class="amt">Spent</th><th class="amt">Left</th><th style="width:22%">Used</th></tr></thead><tbody>
      ${rows.map((b) => `<tr><td>${esc(b.category)}</td><td class="amt">${limitInput(b)}</td>
        <td>${b.id ? `<input type="checkbox" data-roll="${b.id}" ${b.rollover ? 'checked' : ''} aria-label="Carry over ${esc(b.category)}">` : ''}</td><td class="amt">${b.rollover && b.carry ? `<span class="${b.carry < 0 ? 'neg' : 'pos'}">${money(b.carry)}</span>` : '—'}</td>
        <td class="amt">${money(b.spent)}</td><td class="amt ${num(b.monthly_limit) && b.spent > b.available ? 'neg' : ''}">${num(b.monthly_limit) ? money(C.r2(b.available - b.spent)) : '—'}</td>
        <td>${num(b.monthly_limit) ? `<div class="row" style="flex-wrap:nowrap"><div style="flex:1">${meter(b.used, 0.75, 1)}</div><span class="num" style="width:44px;text-align:right">${pct(b.used)}</span></div>` : ''}</td></tr>`).join('')}
      </tbody><tfoot><tr><td>Total</td><td class="amt">${money(lim)}</td><td></td><td></td><td class="amt">${money(flows.expense)}</td><td class="amt">${lim ? money(C.r2(lim - flows.expense)) : '—'}</td><td></td></tr></tfoot></table></div></div>
      <p class="hint" style="margin-top:10px">Roll over carries unused budget into the next month, and takes overspending off it. Alerts show at 75%, 90% and 100%.</p>`;
    } else if (mode === 'zero') {
      const left = C.r2(flows.income - lim);
      body = `<section class="panel" style="margin-bottom:20px"><div class="figs" style="border-top:0;margin-top:0;grid-template-columns:repeat(3,1fr)">
        <div class="fig"><div class="fig-label">Income this month</div><div class="fig-value">${money0(flows.income)}</div></div>
        <div class="fig"><div class="fig-label">Given a job</div><div class="fig-value">${money0(lim)}</div></div>
        <div class="fig"><div class="fig-label">Left to assign</div><div class="fig-value ${left < 0 ? 'neg' : left > 0 ? '' : 'pos'}">${money0(left)}</div><div class="fig-note">${left === 0 ? 'Every rupee has a job' : left > 0 ? 'Give these rupees a job below, or to savings' : 'You’ve assigned more than you earned'}</div></div></div></section>
        <div class="panel" style="padding:4px 8px"><table class="ledger"><thead><tr><th>Category</th><th class="amt">Assigned</th><th class="amt">Spent</th><th class="amt">Left</th></tr></thead><tbody>
        ${rows.filter((b) => b.id || b.isCat).map((b) => `<tr><td>${esc(b.category)}</td><td class="amt">${limitInput(b)}</td><td class="amt">${money(b.spent)}</td><td class="amt ${b.spent > num(b.monthly_limit) ? 'neg' : ''}">${money(C.r2(num(b.monthly_limit) - b.spent))}</td></tr>`).join('')}</tbody></table></div>
        <p class="hint" style="margin-top:10px">Zero-based budgeting: assign every rupee of this month's income to a category (savings counts too) until “Left to assign” is zero.</p>`;
    } else {
      const r = C.rule503020(S.data.transactions, S.data.categories, mk);
      const bar = (label, val, target, good) => `<div class="line"><div><b>${label}</b> <span class="muted">target ${money0(target)}</span></div><div class="num" style="text-align:right">${money0(val)} <span class="muted">${r.income ? pct(val / r.income) : ''}</span></div>${meter(target ? val / target : 0, good ? 2 : 0.9, good ? 2 : 1)}</div>`;
      body = `<div class="grid-2"><section class="panel"><div class="panel-head"><h2>${fmonth(mk)}</h2><span class="muted">Income ${money0(r.income)}</span></div>
        ${r.income ? `<div class="lines">${bar('Needs (50%)', r.needs, r.target.needs)}${bar('Wants (30%)', r.wants, r.target.wants)}${bar('Savings (20%)', Math.max(0, r.savings), r.target.savings, true)}</div>
        <p class="muted" style="margin-bottom:0">${r.savings >= r.target.savings ? 'You’re saving at least 20% of your income.' : `Save ${money0(r.target.savings - r.savings)} more to reach 20%.`}</p>` : '<p class="muted">Add this month’s income to compare against 50/30/20.</p>'}</section>
        <section class="panel"><div class="panel-head"><h2>Which group each category is in</h2></div><table class="ledger"><tbody>
        ${(S.data.categories || []).filter((c) => c.kind === 'expense').map((c) => `<tr><td>${esc(c.name)}</td><td style="text-align:right"><select data-grp="${c.id}" aria-label="Group for ${esc(c.name)}">${['Needs', 'Wants', 'Savings'].map((g) => `<option ${C.groupOfCategory(c.name, S.data.categories) === g ? 'selected' : ''}>${g}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></section></div>`;
    }
    main(head('Budget', `${fmonth(mk)}: spent ${money(flows.expense)}${lim ? ` of ${money0(lim)} budgeted` : ''}.`,
      `<input type="month" value="${mk}" data-month aria-label="Month"><button class="btn" data-add="budgets">Add budget</button>`) +
      `<div class="tabs" role="tablist" style="margin-bottom:18px">${tabs.map(([k, t]) => `<button class="tab ${mode === k ? 'on' : ''}" data-mode="${k}" role="tab" aria-selected="${mode === k}">${t}</button>`).join('')}</div>` + body);
    $('[data-month]').addEventListener('change', (e) => { S.month = e.target.value || null; render(); });
    $$('[data-mode]').forEach((b) => b.addEventListener('click', () => { try { localStorage.setItem('tu-budget-mode', b.dataset.mode); } catch (e) { /* */ } render(); }));
    $$('[data-budget],[data-newbudget]').forEach((inp) => {
      const save = async () => {
        const v = inp.value === '' ? 0 : +inp.value;
        try {
          if (inp.dataset.newbudget) { if (!v) return; await store.insert('budgets', { category: inp.dataset.newbudget, monthly_limit: v }); }
          else { const b = S.data.budgets.find((x) => x.id === inp.dataset.budget); if (num(b.monthly_limit) === v) return; await store.update('budgets', b.id, { monthly_limit: v }); }
          toast('Budget saved'); reload();
        } catch (e) { fail(e); }
      };
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
      inp.addEventListener('change', save);
    });
    $$('[data-roll]').forEach((c) => c.addEventListener('change', async () => { try { await store.update('budgets', c.dataset.roll, { rollover: c.checked }); reload(); } catch (e) { fail(e); } }));
    $$('[data-grp]').forEach((sel) => sel.addEventListener('change', async () => { try { await store.update('categories', sel.dataset.grp, { grp: sel.value }); reload(); } catch (e) { fail(e); } }));
  };

  // =====================================================================
  // Investments: allocation and returns
  // =====================================================================
  T.after.investments = function () {
    const inv = S.data.investments || []; if (!inv.length) return;
    const alloc = C.allocation(inv, today());
    const x = C.portfolioXirr(inv, today());
    append(`<div class="grid-2" style="margin-top:24px"><section class="panel"><div class="panel-head"><h2>Asset allocation</h2></div><div class="chart"><canvas id="ch-alloc" role="img" aria-label="Asset allocation"></canvas></div></section>
      <section class="panel"><div class="panel-head"><h2>Returns</h2><span class="muted">Portfolio XIRR ${x === null ? '—' : pct(x)}</span></div><table class="ledger"><thead><tr><th>Holding</th><th class="amt">Gain</th><th class="amt">CAGR</th></tr></thead><tbody>
      ${inv.map((i) => { const v = C.investmentValue(i, today()); const g = C.cagr(i.invested, v, i.start_date, today()); return `<tr><td>${esc(i.name)}<span class="sub">${esc(i.type)}</span></td><td class="amt ${v - num(i.invested) < 0 ? 'neg' : 'pos'}">${money(C.r2(v - num(i.invested)))}</td><td class="amt">${g === null ? '<span class="muted">—</span>' : pct(g)}</td></tr>`; }).join('')}
      </tbody></table><p class="hint">CAGR needs a start date and at least a month of history. XIRR treats each holding as one investment on its start date.</p></section></div>`);
    chart('ch-alloc', { type: 'doughnut', data: { labels: alloc.map((a) => a.type), datasets: [{ data: alloc.map((a) => a.value), backgroundColor: alloc.map((_, i) => PALETTE[i % PALETTE.length]), borderColor: '#fff', borderWidth: 2 }] },
      options: { maintainAspectRatio: false, cutout: '60%', plugins: { legend: { position: 'right' }, tooltip: { callbacks: { label: (c) => `${c.label}: ${money(c.parsed)}` } } } } });
  };

  // =====================================================================
  // Analysis: net worth timeline, cash-flow diagram, spending heatmap
  // =====================================================================
  T.after.analytics = function () {
    const mk = S.month || thisMonth();
    const snaps = (S.data.snapshots || []).slice().sort((a, b) => a.month.localeCompare(b.month));
    append(`<section class="panel" style="margin-top:24px"><div class="panel-head"><h2>Net worth over time</h2><span class="muted">Saved once a month when you open Tally Up</span></div>
        ${snaps.length > 1 ? '<div class="chart"><canvas id="ch-nw" role="img" aria-label="Net worth by month"></canvas></div>' : `<p class="muted">The timeline starts this month${snaps[0] ? ` at ${money0(snaps[0].net_worth)}` : ''}. Each month adds a point.</p>`}</section>
      <section class="panel" style="margin-top:24px"><div class="panel-head"><h2>Where the money went</h2><span class="muted">${fmonth(mk)}</span></div><div data-sankey></div></section>
      <section class="panel" style="margin-top:24px"><div class="panel-head"><h2>Spending by day</h2><span class="muted">Last 26 weeks</span></div><div data-heatmap></div></section>`);
    if (snaps.length > 1) chart('ch-nw', { type: 'line', data: { labels: snaps.map((s) => fmonth(s.month)), datasets: [
      { label: 'Net worth', data: snaps.map((s) => s.net_worth), borderColor: '#F4F1EA', backgroundColor: '#F4F1EA', tension: 0.25 },
      { label: 'You have', data: snaps.map((s) => s.assets), borderColor: '#4ADE9B', backgroundColor: '#4ADE9B', borderDash: [4, 4], pointRadius: 2 },
      { label: 'You owe', data: snaps.map((s) => s.obligations), borderColor: '#FF6B7A', backgroundColor: '#FF6B7A', borderDash: [4, 4], pointRadius: 2 }] },
      options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom' }, tooltip: tipMoney }, scales: { y: { ticks: { callback: rupeeTick } }, x: { grid: { display: false } } } } });
    $('[data-sankey]').innerHTML = sankey(C.cashFlow(S.data.transactions, mk));
    $('[data-heatmap]').innerHTML = heatmap();
  };
  function sankey(cf) {
    const src = Object.entries(cf.income).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    let dst = Object.entries(cf.spend).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    if (dst.length > 8) { const rest = dst.slice(7).reduce((a, [, v]) => a + v, 0); dst = dst.slice(0, 7).concat([['Everything else', rest]]); }
    const totIn = src.reduce((a, [, v]) => a + v, 0), totOut = dst.reduce((a, [, v]) => a + v, 0);
    if (!totIn && !totOut) return '<p class="muted">No income or spending recorded this month.</p>';
    if (cf.invested > 0) dst.push(['Invested', cf.invested]);
    const used = dst.reduce((a, [, v]) => a + v, 0);
    if (totIn > used) dst.push(['Kept / saved', totIn - used]);
    if (used > totIn) src.push(['From savings', used - totIn]);
    const W = 860, H = 360, nodeW = 14, gap = 8, total = Math.max(totIn, used);
    const scale = (H - gap * (Math.max(src.length, dst.length) - 1)) / total;
    const lay = (list, x) => { let y = 0; return list.map(([name, v]) => { const h = Math.max(2, v * scale); const n = { name, v, x, y, h }; y += h + gap; return n; }); };
    const L = lay(src, 200), R = lay(dst, W - 214), midX = W / 2 - nodeW / 2;
    const midH = total * scale; const mid = { x: midX, y: (H - midH) / 2, h: midH };
    let ly = mid.y, ry = mid.y; const paths = [];
    const ribbon = (x0, y0, x1, y1, h, color) => `<path d="M${x0},${y0} C${(x0 + x1) / 2},${y0} ${(x0 + x1) / 2},${y1} ${x1},${y1} L${x1},${y1 + h} C${(x0 + x1) / 2},${y1 + h} ${(x0 + x1) / 2},${y0 + h} ${x0},${y0 + h} Z" fill="${color}" fill-opacity=".28"/>`;
    L.forEach((n, i) => { paths.push(ribbon(n.x + nodeW, n.y, mid.x, ly, n.h, n.name === 'From savings' ? '#FF6B7A' : '#4ADE9B')); ly += n.h; void i; });
    R.forEach((n, i) => { const c = n.name === 'Kept / saved' ? '#4ADE9B' : n.name === 'Invested' ? '#7AA2FF' : PALETTE[(i + 1) % PALETTE.length]; paths.push(ribbon(mid.x + nodeW, ry, n.x, n.y, n.h, c)); ry += n.h; });
    const node = (n, color, anchor) => `<rect x="${n.x}" y="${n.y}" width="${nodeW}" height="${n.h}" rx="3" fill="${color}"/><text x="${anchor === 'end' ? n.x - 8 : n.x + nodeW + 8}" y="${n.y + n.h / 2}" dy=".35em" text-anchor="${anchor}" class="sk-label">${esc(n.name)} <tspan class="sk-val">${money0(n.v)}</tspan></text>`;
    return `<div class="table-wrap"><svg viewBox="-10 -6 ${W + 20} ${H + 12}" class="sankey" role="img" aria-label="Income flowing into spending and savings">${paths.join('')}
      ${L.map((n) => node(n, n.name === 'From savings' ? '#FF6B7A' : '#4ADE9B', 'end')).join('')}<rect x="${mid.x}" y="${mid.y}" width="${nodeW}" height="${mid.h}" rx="3" fill="#F4F1EA"/>
      ${R.map((n, i) => node(n, n.name === 'Kept / saved' ? '#4ADE9B' : n.name === 'Invested' ? '#7AA2FF' : PALETTE[(i + 1) % PALETTE.length], 'start')).join('')}</svg></div>`;
  }
  function heatmap() {
    const end = new Date(); end.setHours(0, 0, 0, 0);
    const start = new Date(end); start.setDate(start.getDate() - (7 * 26 - 1) - ((end.getDay() + 6) % 7 === 6 ? 0 : 0));
    while (start.getDay() !== 1) start.setDate(start.getDate() - 1);
    const data = C.dailySpend(S.data.transactions, C.iso(start), C.iso(end));
    const vals = Object.values(data).filter((v) => v > 0).sort((a, b) => a - b);
    const q = (p) => vals.length ? vals[Math.min(vals.length - 1, Math.floor(p * vals.length))] : 0;
    const steps = [q(0.25), q(0.5), q(0.75), q(0.92)];
    const level = (v) => (v <= 0 ? 0 : v <= steps[0] ? 1 : v <= steps[1] ? 2 : v <= steps[2] ? 3 : 4);
    const cell = 14, gapc = 3; let x = 0; const cells = []; const monthsLbl = [];
    for (let d = new Date(start), col = 0; d <= end; col++) {
      for (let r = 0; r < 7 && d <= end; r++) {
        const k = C.iso(d), v = data[k] || 0;
        if (d.getDate() <= 7 && r === 0) monthsLbl.push(`<text x="${col * (cell + gapc)}" y="-6" class="hm-m">${MONTHS[d.getMonth()]}</text>`);
        cells.push(`<rect x="${col * (cell + gapc)}" y="${r * (cell + gapc)}" width="${cell}" height="${cell}" rx="3" class="hm l${level(v)}"><title>${fdate(k)}: ${v > 0 ? money(v) : 'no spending'}</title></rect>`);
        d.setDate(d.getDate() + 1);
      }
      x = col;
    }
    const w = (x + 1) * (cell + gapc);
    return `<div class="table-wrap"><svg viewBox="-34 -20 ${w + 40} ${7 * (cell + gapc) + 24}" class="heatmap" role="img" aria-label="Daily spending for the last 26 weeks">${monthsLbl.join('')}
      ${['Mon', '', 'Wed', '', 'Fri', '', ''].map((t, i) => (t ? `<text x="-8" y="${i * (cell + gapc) + cell - 3}" text-anchor="end" class="hm-m">${t}</text>` : '')).join('')}${cells.join('')}</svg></div>
      <div class="row hm-legend"><span class="hint">Less</span>${[0, 1, 2, 3, 4].map((l) => `<span class="hm-key l${l}"></span>`).join('')}<span class="hint">More</span></div>`;
  }

  // =====================================================================
  // Planning & tax: FIRE calculator and tax report
  // =====================================================================
  T.views.planning = function () {
    const s = C.summary(S.data, today());
    const tr = C.trend(S.data.transactions, thisMonth(), 12).filter((m) => m.income || m.expense);
    const avgSpend = tr.length ? tr.reduce((a, m) => a + m.expense, 0) / tr.length : 0;
    const avgSave = tr.length ? tr.reduce((a, m) => a + m.saved, 0) / tr.length : 0;
    const F = S.fire = S.fire || { corpus: Math.round(Math.max(0, s.liquid + s.invested)), saving: Math.round(Math.max(0, avgSave)), expenses: Math.round(avgSpend * 12), ret: 10, infl: 6, swr: 4 };
    const res = C.fire({ corpus: F.corpus, monthlySaving: F.saving, annualExpenses: F.expenses, returnRate: F.ret / 100, inflation: F.infl / 100, swr: F.swr / 100 });
    const fyNow = C.fyOf(today());
    const fy = S.fy ?? fyNow;
    const tax = C.taxSummary(S.data, fy);
    const fyYears = [...new Set([fyNow, ...(S.data.transactions || []).filter((t) => t.date).map((t) => C.fyOf(t.date))])].sort((a, b) => b - a);
    const inp = (k, label, step, unit) => `<label class="f">${label}<div class="input-unit"><input type="number" step="${step}" data-fire="${k}" value="${F[k]}">${unit ? `<span>${unit}</span>` : ''}</div></label>`;
    main(head('Planning & tax', 'When could work become optional, and what can you claim this year?') + `
      <section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Financial independence (FIRE)</h2><span class="muted">Filled in from your data. Change any number.</span></div>
        <div class="form-grid fire-grid">${inp('corpus', 'Money you have now (savings + investments)', 1000)}${inp('saving', 'Saved each month', 500)}${inp('expenses', 'Yearly spending', 1000)}
          ${inp('ret', 'Expected return', 0.5, '% a year')}${inp('infl', 'Inflation', 0.5, '% a year')}${inp('swr', 'Safe withdrawal rate', 0.25, '% a year')}</div>
        <div class="figs" style="grid-template-columns:repeat(3,1fr)"><div class="fig"><div class="fig-label">You need (today's money)</div><div class="fig-value">${res.target ? money0(res.target) : '—'}</div><div class="fig-note">Yearly spending ÷ withdrawal rate</div></div>
          <div class="fig"><div class="fig-label">You could be independent in</div><div class="fig-value">${res.years === null ? (res.target ? 'Over 60 yrs' : '—') : res.years === 0 ? 'Now' : res.years + ' yrs'}</div><div class="fig-note">${res.years ? `Around ${new Date().getFullYear() + res.years}` : ''}</div></div>
          <div class="fig"><div class="fig-label">Target then (with inflation)</div><div class="fig-value">${res.futureTarget ? money0(res.futureTarget) : '—'}</div></div></div>
        ${res.series.length > 1 ? '<div class="chart" style="margin-top:12px"><canvas id="ch-fire" role="img" aria-label="Savings growth against the target"></canvas></div>' : ''}
        <p class="hint">A projection, not a promise: returns and inflation change. The 4% rule assumes a mixed portfolio over about 30 years.</p></section>
      <section class="panel"><div class="panel-head"><h2>Tax deductions</h2><div class="row"><select data-fy aria-label="Financial year">${fyYears.map((y) => `<option value="${y}" ${y === fy ? 'selected' : ''}>FY ${y}–${String(y + 1).slice(2)}</option>`).join('')}</select><button class="btn ghost small" data-tax-csv>Export CSV</button></div></div>
        ${tax.sections.length ? `<table class="ledger"><thead><tr><th>Section</th><th class="amt">Recorded</th><th class="amt">Limit</th><th class="amt">You can claim</th><th style="width:22%"></th></tr></thead><tbody>
          ${tax.sections.map((x) => `<tr><td><b>${esc(x.section)}</b></td><td class="amt">${money(x.total)}</td><td class="amt">${x.limit ? money0(x.limit) : 'No fixed limit'}</td><td class="amt">${money(x.claimable)}</td><td>${x.limit ? meter(x.total / x.limit, 2, 2) : ''}</td></tr>`).join('')}</tbody></table>
          <details style="margin-top:12px"><summary>All ${tax.items.length} entries</summary><table class="ledger"><tbody>${tax.items.map((i) => `<tr><td>${fdate(i.date)}</td><td>${esc(i.description || '')}<span class="sub">${esc(i.section)} · ${i.source}</span></td><td class="amt">${money(i.amount)}</td></tr>`).join('')}</tbody></table></details>`
          : `<p class="muted">Nothing tagged for FY ${fy}–${String(fy + 1).slice(2)} yet. When you add a transaction or investment, choose its tax deduction (for example 80C for PPF/ELSS, 80D for health insurance) and it shows up here.</p>`}
        <p class="hint">Limits shown are for the old tax regime; the new regime allows few of these. Check with a tax adviser before filing.</p></section>`);
    $$('[data-fire]').forEach((el) => el.addEventListener('change', () => { F[el.dataset.fire] = num(el.value); render(); }));
    $('[data-fy]').addEventListener('change', (e) => { S.fy = +e.target.value; render(); });
    $('[data-tax-csv]').addEventListener('click', () => download(`tax-FY${fy}-${fy + 1}.csv`, ['date,section,description,amount,source'].concat(tax.items.map((i) => [i.date, i.section, i.description, i.amount, i.source].map(csvCell).join(','))).join('\n'), 'text/csv'));
    if ($('#ch-fire')) chart('ch-fire', { type: 'line', data: { labels: res.series.map((r) => new Date().getFullYear() + r.year), datasets: [
      { label: 'Your money', data: res.series.map((r) => r.corpus), borderColor: '#4ADE9B', backgroundColor: '#4ADE9B', tension: 0.2, pointRadius: 0 },
      { label: 'Amount needed', data: res.series.map((r) => r.target), borderColor: '#E3B55B', backgroundColor: '#E3B55B', borderDash: [5, 4], pointRadius: 0 }] },
      options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom' }, tooltip: tipMoney }, scales: { y: { ticks: { callback: rupeeTick } }, x: { grid: { display: false } } } } });
  };

  // =====================================================================
  // Lent & borrowed: split a bill
  // =====================================================================
  T.after.people = function () {
    const row = $('.page-head .row'); if (!row) return;
    row.insertAdjacentHTML('afterbegin', '<button class="btn ghost" data-split-bill>Split a bill</button>');
    $('[data-split-bill]').addEventListener('click', () => {
      modal('Split a bill', `<div class="form-grid"><label class="f wide">What was it for<input data-sb="desc" placeholder="Dinner at Toit"></label>
        <label class="f">Total paid<input type="number" step="any" min="0" data-sb="total"></label><label class="f">Date<input type="date" data-sb="date" value="${today()}"></label>
        <label class="f wide">Split with<input data-sb="people" placeholder="Rohit, Meera, Aman" list="dl_people"><datalist id="dl_people">${[...new Set((S.data.ledger || []).map((e) => e.person))].map((p) => `<option value="${esc(p)}">`).join('')}</datalist><span class="hint">Separate names with commas. The bill is split equally, including you.</span></label>
        <label class="f">You paid from<select data-sb="acct"><option value="">Don’t record a payment</option>${acctOpts().map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select></label>
        <label class="f">Your share's category<select data-sb="cat">${catOpts('expense').map(([v]) => `<option ${v === 'Food & Dining' ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label></div>
        <p class="muted" data-sb-preview style="margin-bottom:0"></p>`, '<span></span><div class="row"><button type="button" class="btn ghost" data-close>Cancel</button><button type="button" class="btn" data-sb-save>Split</button></div>');
      const d = dlg(); const g = (k) => $(`[data-sb="${k}"]`, d).value.trim();
      const calc = () => { const people = g('people').split(',').map((x) => x.trim()).filter(Boolean); const total = num(g('total')); const share = people.length ? C.r2(total / (people.length + 1)) : 0; return { people, total, share }; };
      const prev = () => { const { people, total, share } = calc(); $('[data-sb-preview]', d).textContent = people.length && total ? `Each person owes you ${money(share)}. Your share is ${money(C.r2(total - share * people.length))}.` : ''; };
      $$('[data-sb]', d).forEach((el) => el.addEventListener('input', prev));
      $('[data-sb-save]', d).addEventListener('click', async () => {
        const { people, total, share } = calc();
        if (!total || !people.length) return errLine('Enter the total and at least one name.');
        const desc = g('desc') || 'Split bill', date = g('date') || today(), acct = g('acct');
        try {
          if (acct) { const bad = C.overdrafts(S.data.accounts, S.data.transactions, [{ from_account_id: acct, type: 'Expense', amount: total, date }], []); if (bad.length) return errLine(T.overdraftMsg(bad[0])); }
          for (const p of people) await store.insert('ledger', { person: p, direction: 'Lent', amount: share, returned: 0, date, notes: desc });
          if (acct) {
            await store.insert('transactions', { date, type: 'Expense', description: desc, category: g('cat'), from_account_id: acct, amount: C.r2(total - share * people.length), notes: 'Your share of a split bill' });
            await store.insert('transactions', { date, type: 'Transfer', description: `${desc}: paid for ${people.join(', ')}`, category: 'Transfer / Payment', from_account_id: acct, amount: C.r2(share * people.length), notes: 'Tracked under Lent & borrowed' });
          }
          d.close(); toast('Bill split'); reload();
        } catch (e) { errLine(e.message); }
      });
    });
  };

  // =====================================================================
  // Settings: alerts, sharing, privacy & lock, rules, backups & exports
  // =====================================================================
  T.after.settings = async function () {
    const isLive = store.mode === 'live' && !!store.shares;
    const owner = T.bookRole() === 'owner';
    const rules = S.data.rules || [];
    const L = T.lock;
    append(`<div class="grid-2" style="margin-top:24px">
      <section class="panel"><div class="panel-head"><h2>Alerts</h2></div>
        ${isLive ? `<label class="f" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" data-alerts ${S.profile && S.profile.alerts_email !== false ? 'checked' : ''}> Email me about bills due, budgets at 75/90/100%, renewals and price changes</label>
          <p class="hint" data-cron-hint>Emails are sent by a daily job on the server.</p>` : '<p class="muted">Email alerts work on the live site.</p>'}
        <p class="muted" style="margin-bottom:0">Alerts also show on the Overview under “Needs attention”.</p></section>
      <section class="panel"><div class="panel-head"><h2>Privacy & lock</h2></div>
        <label class="f" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" data-priv-default ${document.body.classList.contains('privacy') ? 'checked' : ''}> Hide amounts (privacy mode)</label>
        <p class="hint" style="margin-top:4px">Blurs every amount and chart, for using Tally Up in public. Also on the top bar.</p>
        <h3 style="margin:16px 0 8px">App lock on this device</h3>
        ${L.enabled() ? `<p class="muted" style="margin:0 0 10px">Locked with a PIN${L.hasBio() ? ' and fingerprint / face' : ''}. Locks after ${L.minutes()} minutes without use and when you reopen Tally Up.</p>
          <div class="row">${!L.hasBio() && L.bioAvailable() ? '<button class="btn ghost small" data-bio>Also unlock with fingerprint / face</button>' : ''}<select data-lock-min aria-label="Lock after">${[1, 5, 15, 30, 60].map((m) => `<option value="${m}" ${L.minutes() === m ? 'selected' : ''}>Lock after ${m} min</option>`).join('')}</select><button class="btn ghost small" data-lock-off>Turn off lock</button></div>`
          : `<form class="row" data-pin-form><input type="password" inputmode="numeric" pattern="[0-9]*" minlength="4" maxlength="8" placeholder="New PIN (4–8 digits)" data-pin1 aria-label="New PIN" style="width:170px"><input type="password" inputmode="numeric" maxlength="8" placeholder="Repeat PIN" data-pin2 aria-label="Repeat PIN" style="width:140px"><button class="btn ghost small">Set PIN</button></form><p class="hint">The PIN is stored only on this device, as a scrambled hash.</p>`}
      </section></div>
      <div class="grid-2" style="margin-top:24px">
      <section class="panel"><div class="panel-head"><h2>Shared budget (household)</h2></div>
        ${isLive && owner ? `<p class="muted" style="margin-top:0">Let a partner or family member see your Tally Up, or add entries to it. They sign in with their own account and switch books from the top bar.</p>
          <form class="row" data-share-form><input type="email" placeholder="Their email" data-share-email required style="flex:1;min-width:180px"><select data-share-role><option value="viewer">Can view</option><option value="editor">Can add and edit</option></select><button class="btn ghost small">Share</button></form>
          <div data-shares style="margin-top:10px"><p class="hint">Loading…</p></div>` : isLive ? '<p class="muted">You’re looking at a book someone shared with you. Switch back to your own book to manage sharing.</p>' : '<p class="muted">Sharing works on the live site.</p>'}</section>
      <section class="panel"><div class="panel-head"><h2>Auto-categorise rules</h2><button class="btn small" data-add="rules">Add rule</button></div>
        ${rules.length ? `<table class="ledger"><tbody>${rules.map((r) => `<tr class="clickable" data-edit="rules:${r.id}"><td>Contains “${esc(r.match_text)}”</td><td>→ ${esc(r.category || r.type || '')}${r.tags ? ` <span class="tag">#${esc(r.tags)}</span>` : ''}</td></tr>`).join('')}</tbody></table>
          <button class="btn ghost small" data-apply-rules style="margin-top:10px">Apply to entries without a category</button>` : '<p class="muted">Example: if the description contains “swiggy, zomato”, set the category to Food & Dining. Rules apply as you type and when importing.</p>'}</section></div>
      <section class="panel" style="margin-top:24px"><div class="panel-head"><h2>Exports & backups</h2></div>
        <div class="row"><button class="btn ghost" data-xlsx>Download Excel (all data)</button><button class="btn ghost" data-csv-all>Download transactions CSV</button></div>
        ${isLive && owner ? `<h3 style="margin:18px 0 8px">Automatic encrypted backups</h3><p class="muted" style="margin-top:0">The daily job keeps 14 days of encrypted backups on the server. Download one to restore with “Restore from backup” above.</p>
          <div class="row" style="margin-bottom:8px"><button class="btn ghost small" data-backup-now>Back up now</button></div><div data-backups><p class="hint">Loading…</p></div>` : ''}
        ${isLive && owner ? '<h3 style="margin:22px 0 8px" class="neg">Delete my account</h3><p class="muted" style="margin-top:0">Removes your account and every entry for good.</p><button class="btn ghost small" data-del-acct style="color:var(--garnet)">Delete my account</button>' : ''}
      </section>`);

    // privacy
    $('[data-priv-default]').addEventListener('change', (e) => { document.body.classList.toggle('privacy', e.target.checked); try { localStorage.setItem('tu-privacy', e.target.checked ? '1' : ''); } catch (er) { /* */ } render(); });
    // lock
    const pf = $('[data-pin-form]');
    if (pf) pf.addEventListener('submit', async (e) => { e.preventDefault(); const a = $('[data-pin1]').value, b = $('[data-pin2]').value; if (!/^\d{4,8}$/.test(a)) return toast('Use 4 to 8 digits.', true); if (a !== b) return toast('The two PINs don’t match.', true); await L.setPin(a); toast('App lock on'); render(); });
    const bio = $('[data-bio]'); if (bio) bio.addEventListener('click', async () => { try { await L.enableBio(); toast('Fingerprint / face unlock on'); render(); } catch (e) { toast('This device couldn’t set that up. You can keep using your PIN.', true); } });
    const lmin = $('[data-lock-min]'); if (lmin) lmin.addEventListener('change', () => { L.setMinutes(+lmin.value); toast('Saved'); });
    const off = $('[data-lock-off]'); if (off) off.addEventListener('click', () => { L.clear(); toast('App lock off'); render(); });
    // alerts
    const al = $('[data-alerts]');
    if (al) al.addEventListener('change', async () => { try { S.profile = await store.saveProfile(S.session.user.id, { alerts_email: al.checked }); toast(al.checked ? 'Email alerts on' : 'Email alerts off'); } catch (e) { fail(e); } });
    // rules
    const ap = $('[data-apply-rules]');
    if (ap) ap.addEventListener('click', async () => {
      const todo = (S.data.transactions || []).filter((t) => !t.category && ['Expense', 'Refund', 'Income'].includes(t.type)).map((t) => ({ t, hit: C.applyRules(rules, t) })).filter((x) => x.hit && x.hit.category);
      try { for (const { t, hit } of todo) await store.update('transactions', t.id, { category: hit.category, ...(hit.tags && !t.tags ? { tags: hit.tags } : {}) }); toast(`Updated ${todo.length} entr${todo.length === 1 ? 'y' : 'ies'}`); reload(); } catch (e) { fail(e); }
    });
    // exports
    $('[data-xlsx]').addEventListener('click', exportExcel);
    $('[data-csv-all]').addEventListener('click', () => {
      const cols = ['date', 'description', 'type', 'category', 'from_account', 'to_account', 'amount', 'tags', 'tax_section', 'notes'];
      download(`transactions-${today()}.csv`, [cols.join(',')].concat((S.data.transactions || []).map((t) => [t.date, t.description, t.type, t.category, acctName(t.from_account_id), acctName(t.to_account_id), t.amount, t.tags, t.tax_section, t.notes].map(csvCell).join(','))).join('\n'), 'text/csv');
    });
    if (!isLive) return;
    try {
      const info = await store.serverInfo();
      const ch = $('[data-cron-hint]'); if (ch && owner) ch.innerHTML = `Emails, automatic EMI entries and backups run from a daily job. Set it up once in hPanel → Advanced → Cron Jobs: choose PHP, once a day, and use<br><code>${esc(info.cron_command)}</code>`;
    } catch (e) { /* not critical */ }
    if (owner) {
      const loadShares = async () => {
        const list = await store.shares();
        $('[data-shares]').innerHTML = list.length ? `<table class="ledger"><tbody>${list.map((s) => `<tr><td>${esc(s.member_email)}</td><td>${s.role === 'editor' ? 'Can add and edit' : 'Can view'}</td><td style="text-align:right"><button class="link" data-unshare="${s.id}">Remove</button></td></tr>`).join('')}</tbody></table>` : '<p class="hint">Not shared with anyone.</p>';
        $$('[data-unshare]').forEach((b) => b.addEventListener('click', async () => { await store.shareRemove(b.dataset.unshare); toast('Removed'); loadShares(); }));
      };
      $('[data-share-form]').addEventListener('submit', async (e) => { e.preventDefault(); try { await store.shareAdd($('[data-share-email]').value, $('[data-share-role]').value); $('[data-share-email]').value = ''; toast('Shared. They’ll get an email.'); loadShares(); } catch (er) { fail(er); } });
      loadShares().catch(() => {});
      const loadBackups = async () => {
        const list = await store.backups();
        $('[data-backups]').innerHTML = list.length ? `<table class="ledger"><tbody>${list.map((b) => `<tr><td>${fdate(b.date)}</td><td class="muted">${Math.round(b.size / 1024)} KB, encrypted</td><td style="text-align:right"><button class="link" data-bk="${b.date}">Download</button></td></tr>`).join('')}</tbody></table>` : '<p class="hint">No backups yet. They appear once the daily job runs, or press “Back up now”.</p>';
        $$('[data-bk]').forEach((b) => b.addEventListener('click', async () => { try { const j = await store.backupGet(b.dataset.bk); download(`tallyup-backup-${b.dataset.bk}.json`, JSON.stringify(j, null, 1), 'application/json'); } catch (e) { fail(e); } }));
      };
      $('[data-backup-now]').addEventListener('click', async () => { try { await store.backupNow(); toast('Backup saved'); loadBackups(); } catch (e) { fail(e); } });
      loadBackups().catch(() => {});
      const del = $('[data-del-acct]');
      del.addEventListener('click', async () => {
        if (del.dataset.armed !== '1') { del.dataset.armed = '1'; del.textContent = 'Yes, delete my account and all entries'; del.classList.add('danger'); del.style.color = '#fff'; return; }
        try { await store.deleteAccount(); toast('Account deleted'); } catch (e) { fail(e); }
      });
    }
  };
  function loadScript(src) { return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not load the Excel tool. Check your connection.')); document.head.appendChild(s); }); }
  async function exportExcel() {
    try {
      if (!window.XLSX) await loadScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
      const wb = XLSX.utils.book_new();
      const s = C.summary(S.data, today());
      const sheets = {
        Accounts: (S.data.accounts || []).map((a) => ({ Name: a.name, Type: a.type, Balance: s.balances[a.id], 'Credit limit': a.credit_limit, 'Interest %': a.interest_rate ? a.interest_rate * 100 : null, Hidden: a.archived ? 'Yes' : '' })),
        Transactions: (S.data.transactions || []).map((t) => ({ Date: t.date, Description: t.description, Type: t.type, Category: t.category, From: acctName(t.from_account_id), To: acctName(t.to_account_id), Amount: t.amount, Tags: t.tags, 'Tax section': t.tax_section, Notes: t.notes })),
        'Card bills': (S.data.card_bills || []).map((b) => ({ Card: acctName(b.account_id), Statement: b.statement_month, Amount: b.statement_amount, Minimum: b.minimum_due, Due: b.due_date, Paid: b.paid_amount, Status: C.billView(b, today()).status })),
        'EMIs & subscriptions': (S.data.recurring || []).map((r) => ({ Name: r.name, Kind: r.kind, Amount: r.amount, Frequency: r.frequency, Day: r.debit_day, Start: r.start_date, End: r.end_date, Account: acctName(r.account_id) })),
        Investments: (S.data.investments || []).map((i) => ({ Name: i.name, Type: i.type, Platform: i.platform, Invested: i.invested, 'Value today': C.investmentValue(i, today()), Start: i.start_date, Maturity: i.maturity_date })),
        'Lent & borrowed': (S.data.ledger || []).map((e) => ({ Date: e.date, Person: e.person, Direction: e.direction, Amount: e.amount, Returned: e.returned, Notes: e.notes })),
        Budgets: (S.data.budgets || []).map((b) => ({ Category: b.category, 'Monthly limit': b.monthly_limit, Rollover: b.rollover ? 'Yes' : '' })),
        Goals: (S.data.goals || []).map((g) => ({ Goal: g.name, Target: g.target, Saved: g.saved, 'Target date': g.target_date })),
      };
      for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{ '': 'No entries' }]), name.slice(0, 31));
      XLSX.writeFile(wb, `tallyup-${today()}.xlsx`);
    } catch (e) { fail(e); }
  }

  // =====================================================================
  // App lock: PIN (and fingerprint / face where the device supports it)
  // =====================================================================
  T.lock = (function () {
    let uid = null, timer = null, locked = false;
    const key = () => 'tu-lock-' + uid;
    const cfg = () => { try { return JSON.parse(localStorage.getItem(key()) || 'null'); } catch (e) { return null; } };
    const saveCfg = (c) => { try { localStorage.setItem(key(), JSON.stringify(c)); } catch (e) { /* */ } };
    const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
    const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    async function hash(pin, salt) {
      if (!(window.crypto && crypto.subtle)) return btoa(salt + ':' + pin);
      return b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin)));
    }
    function arm() {
      clearTimeout(timer);
      const c = cfg(); if (!c || locked) return;
      timer = setTimeout(lockNow, (c.minutes || 5) * 60000);
    }
    ['click', 'keydown', 'mousemove', 'touchstart', 'scroll'].forEach((ev) => window.addEventListener(ev, () => { if (!locked && uid) arm(); }, { passive: true }));
    document.addEventListener('visibilitychange', () => { const c = cfg(); if (document.visibilityState === 'visible' && c && c.hiddenAt && Date.now() - c.hiddenAt > (c.minutes || 5) * 60000) lockNow(); if (document.visibilityState === 'hidden' && c) { c.hiddenAt = Date.now(); saveCfg(c); } });
    function lockNow() {
      const c = cfg(); if (!c) return;
      locked = true; clearTimeout(timer);
      let ov = $('#lock'); if (!ov) { ov = document.createElement('div'); ov.id = 'lock'; document.body.appendChild(ov); }
      document.body.classList.add('is-locked');
      ov.innerHTML = `<div class="lock-card" role="dialog" aria-modal="true" aria-label="Tally Up is locked"><div class="brand" style="justify-content:center">${T.MARK}</div>
        <h2>Locked</h2><form data-unlock class="stack" style="gap:12px"><input type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" placeholder="Enter your PIN" autocomplete="off" aria-label="PIN" data-pin>
        <button class="btn">Unlock</button>${c.cred ? '<button type="button" class="btn ghost" data-bio-unlock>Use fingerprint / face</button>' : ''}</form><p class="neg" data-lock-err aria-live="polite"></p>
        <button class="link" data-forgot-pin>Forgot PIN? Sign out</button></div>`;
      $('[data-pin]', ov).focus();
      $('[data-unlock]', ov).addEventListener('submit', async (e) => { e.preventDefault(); const pin = $('[data-pin]', ov).value; if ((await hash(pin, c.salt)) === c.pinHash) unlock(); else { $('[data-lock-err]', ov).textContent = 'That PIN isn’t right.'; $('[data-pin]', ov).value = ''; } });
      const bb = $('[data-bio-unlock]', ov); if (bb) { bb.addEventListener('click', bioUnlock); if (document.visibilityState === 'visible') setTimeout(bioUnlock, 300); }
      $('[data-forgot-pin]', ov).addEventListener('click', async () => { clear(); unlock(); await store.signOut(); });
    }
    async function bioUnlock() {
      const c = cfg(); if (!c || !c.cred) return;
      try { await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: 'public-key', id: unb64(c.cred) }], userVerification: 'required', timeout: 60000 } }); unlock(); }
      catch (e) { const el = $('[data-lock-err]'); if (el) el.textContent = 'Fingerprint / face didn’t work. Use your PIN.'; }
    }
    function unlock() { locked = false; const ov = $('#lock'); if (ov) ov.remove(); document.body.classList.remove('is-locked'); const c = cfg(); if (c) { c.hiddenAt = null; saveCfg(c); } arm(); }
    function clear() { try { localStorage.removeItem(key()); } catch (e) { /* */ } clearTimeout(timer); }
    return {
      enabled: () => !!(uid && cfg()),
      hasBio: () => !!(cfg() || {}).cred,
      bioAvailable: () => !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext),
      minutes: () => (cfg() || {}).minutes || 5,
      setMinutes: (m) => { const c = cfg(); if (c) { c.minutes = m; saveCfg(c); arm(); } },
      async setPin(pin) { const salt = b64(crypto.getRandomValues(new Uint8Array(12))); saveCfg({ salt, pinHash: await hash(pin, salt), minutes: 5 }); arm(); },
      async enableBio() {
        const cred = await navigator.credentials.create({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: T.APP }, user: { id: crypto.getRandomValues(new Uint8Array(16)), name: (S.session.user.email || 'user'), displayName: (S.profile && S.profile.full_name) || 'Tally Up user' },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' }, timeout: 60000 } });
        const c = cfg(); c.cred = b64(cred.rawId); saveCfg(c);
      },
      clear, lockNow,
      onSignIn(user) { uid = user && user.id; if (!uid) return; if (cfg() && !T.justSignedIn) lockNow(); else arm(); T.justSignedIn = false; },
    };
  })();
})();
