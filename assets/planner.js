/* Tally Up — AI planner: a plan to repay loans and dues, and a complete budget for reaching a goal.
   The numbers always come from the built-in engine (calc.js). When the site owner has switched AI on,
   Claude reads the user's figures and chooses the strategy, amounts and limits; the engine then works out the exact schedule. */
(function () {
  const T = window.TU;
  const { S, C, store, $, $$, esc, money, money0, fdate, fmonth, today, toast, fail, reload, render, head, main, empty, chart, rupeeTick, tipMoney, bookRole } = T;
  T.views = T.views || {};
  const num = C.num;
  const r100 = (x) => Math.round(x / 100) * 100, d100 = (x) => Math.floor(x / 100) * 100, d1000 = (x) => Math.floor(x / 1000) * 1000;
  const monthsFromNow = (n) => (n === null || n === undefined ? '—' : fmonth(C.monthKey(C.addMonths(new Date(), n))));
  const yrs = (m) => (m === null || m === undefined ? '—' : m < 12 ? `${m} month${m === 1 ? '' : 's'}` : `${Math.floor(m / 12)} yr${Math.floor(m / 12) === 1 ? '' : 's'}${m % 12 ? ` ${m % 12} mo` : ''}`);
  const hash = (o) => { let h = 5381; const s = JSON.stringify(o); for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); };
  const P = (S.plan = S.plan || { tab: 'repay', repay: {}, goal: {} });
  const AI = (S.ai = S.ai || { status: null, results: {}, pending: {}, errors: {} });

  // ---------- AI plumbing ----------
  async function aiStatus() {
    if (AI.status || !store.aiStatus) return AI.status;
    try { AI.status = await store.aiStatus(); } catch (e) { AI.status = { enabled: false }; }
    return AI.status;
  }
  function cached(key) {
    if (AI.results[key]) return AI.results[key];
    try { const v = JSON.parse(localStorage.getItem('tu-ai-' + key) || 'null'); if (v && Date.now() - v.at < 864e5) return (AI.results[key] = v); } catch (e) { /* */ }
    return null;
  }
  async function askAI(kind, facts, key, force) {
    if (AI.pending[key] || (!force && cached(key))) return;
    AI.pending[key] = true; delete AI.errors[key];
    try {
      const r = await store.aiPlan(kind, facts);
      const v = { plan: r.plan || {}, model: r.model, at: Date.now() };
      AI.results[key] = v; try { localStorage.setItem('tu-ai-' + key, JSON.stringify(v)); } catch (e) { /* */ }
      if (r.plan && r.plan.monthly === undefined && kind === 'repay') { /* nothing */ }
    } catch (e) { AI.errors[key] = e.message; if (/switched on/.test(e.message)) AI.status = { enabled: false }; }
    AI.pending[key] = false;
    if (S.route === 'planner') render();
  }
  const aiBox = (key, built, kindLabel) => {
    const st = AI.status || {}, res = cached(key), err = AI.errors[key];
    const list = (items) => (items && items.length ? `<ol class="ai-steps">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : '');
    if (st.enabled && AI.pending[key]) return `<section class="panel ai-box"><div class="ai-head"><span class="ai-dot pulse"></span><b>AI is building your ${kindLabel}…</b></div><p class="muted" style="margin:6px 0 0">Reading your income, spending and balances. This takes a few seconds.</p></section>`;
    if (st.enabled && res) {
      const p = res.plan;
      return `<section class="panel ai-box"><div class="ai-head"><span class="ai-dot"></span><b>AI plan</b><span class="muted">by Claude · ${new Date(res.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
        <button class="link" data-ai-refresh style="margin-left:auto">Ask again</button></div>
        ${p.headline ? `<p class="ai-headline">${esc(p.headline)}</p>` : ''}${list(p.steps)}
        ${p.cuts && p.cuts.length ? `<h3 class="ai-sub">Where to trim</h3><ul class="ai-cuts">${p.cuts.map((c) => `<li><span>${esc(c.category)}${c.why ? ` <span class="muted">${esc(c.why)}</span>` : ''}</span><b class="num">${money0(num(c.amount))} a month</b></li>`).join('')}</ul>` : ''}
        ${p.warnings && p.warnings.length ? `<div class="ai-warn">${p.warnings.map((w) => `<p>${esc(w)}</p>`).join('')}</div>` : ''}
        <p class="hint" style="margin:12px 0 0">The amounts and dates below follow this plan. To make it, your totals, categories and debt names were sent to Claude (Anthropic). General guidance, not professional financial advice.</p></section>`;
    }
    return `<section class="panel ai-box"><div class="ai-head"><span class="ai-dot off"></span><b>Built-in plan</b>${err ? `<span class="neg" style="font-size:13px">${esc(err)}</span>` : ''}
      ${st.enabled ? '<button class="link" data-ai-refresh style="margin-left:auto">Try AI again</button>' : '<button class="link" data-ai-setup style="margin-left:auto">Switch on AI</button>'}</div>
      ${built.headline ? `<p class="ai-headline">${esc(built.headline)}</p>` : ''}${list(built.steps)}
      ${built.warnings && built.warnings.length ? `<div class="ai-warn">${built.warnings.map((w) => `<p>${esc(w)}</p>`).join('')}</div>` : ''}
      ${st.enabled ? '' : '<p class="hint" style="margin:12px 0 0">Worked out from your entries by Tally Up’s own planner. When the site owner switches AI on, Claude tailors the strategy, amounts and budget limits to you.</p>'}</section>`;
  };

  function aiSetupDialog() {
    const d = $('#dlg');
    d.innerHTML = `<form method="dialog" novalidate data-aiform><div class="modal-head"><h2>Switch on AI planning</h2><button type="button" class="x" aria-label="Close" data-close>×</button></div>
      <div class="modal-body"><p class="muted" style="margin-top:0">For the site owner. Plans are written by Claude using your Anthropic API key, and each plan uses a small amount of your Anthropic credit. Everyone on this site can then use it, up to ${(AI.status && AI.status.daily_limit) || 25} plans a day each.</p>
        <label class="f">Anthropic API key<input type="password" name="key" autocomplete="off" placeholder="sk-ant-…"></label>
        <p class="hint">Create one at console.anthropic.com → API keys. It’s saved only on your server, in api/config.php, never in GitHub. Leave it empty to switch AI off.</p>
        <label class="f">Database password<input type="password" name="pw" autocomplete="off"></label>
        <p class="hint">The password of the u250373472_tallyup database in hPanel. It proves you own the site.</p>
        <p class="hint err-line neg" aria-live="polite"></p></div>
      <div class="modal-foot"><span></span><div class="row"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn" type="submit">Save</button></div></div></form>`;
    $$('[data-close]', d).forEach((b) => b.addEventListener('click', () => d.close()));
    if (!d.open) d.showModal();
    $('[data-aiform]', d).addEventListener('submit', async (e) => {
      e.preventDefault(); const f = new FormData(e.target); const btn = $('button[type=submit]', d); btn.disabled = true;
      try { const r = await store.aiSetup(String(f.get('pw') || ''), String(f.get('key') || '').trim()); d.close(); AI.status = null; AI.errors = {}; toast(r.enabled ? 'AI planning is on' : 'AI planning is off'); render(); }
      catch (err) { $('.err-line', d).textContent = err.message; btn.disabled = false; }
    });
  }

  // ---------- Repayment plan ----------
  function repayModel() {
    const base = C.planBaseline(S.data, today());
    const debts = C.debtList(S.data, today());
    const s = C.summary(S.data, today());
    const R = P.repay;
    const income = R.income ?? base.income;
    const spending = base.expense;
    const mins = C.r2(debts.reduce((a, d) => a + d.min, 0));
    const surplus = income - spending;
    const engineMonthly = Math.max(Math.ceil(mins / 100) * 100, r100(Math.max(0, surplus) * 0.8));
    const cushion = Math.max(spending, 10000);
    const interestBearing = debts.filter((d) => d.rate > 0).reduce((a, d) => a + d.balance, 0);
    const engineLump = Math.max(0, Math.min(d1000(s.liquid - cushion), d1000(interestBearing)));
    const avE = C.repaySchedule(debts, engineMonthly, 'avalanche', engineLump), sbE = C.repaySchedule(debts, engineMonthly, 'snowball', engineLump);
    const minOnly = C.repaySchedule(debts, mins, 'avalanche', 0);
    const facts = {
      today: today(), income, spending_total: spending, spending: base.byCategory, months_of_history: base.months.length,
      debts: debts.map((d) => ({ name: d.name, kind: d.kind, balance: d.balance, interest_pct_a_year: C.r2(d.rate * 100), interest_assumed: d.assumedRate, minimum_a_month: d.min, due_date: d.due_date || undefined, due_day: d.due_day || undefined })),
      minimums_total: mins, spare_cash: s.liquid, cushion_to_keep: cushion, money_others_owe_you: s.receivable,
      engine: { suggested_monthly: engineMonthly, suggested_cash_now: engineLump,
        avalanche: { months: avE.months, interest: avE.interest }, snowball: { months: sbE.months, interest: sbE.interest }, minimums_only: { months: minOnly.months, interest: minOnly.interest } },
    };
    const key = 'repay-' + hash(facts);
    const ai = AI.status && AI.status.enabled ? cached(key) : null;
    const ap = ai ? ai.plan : {};
    const clampMonthly = (x) => Math.max(mins, Math.min(num(x), Math.max(mins, income)));
    const aiMonthly = num(ap.monthly) ? clampMonthly(r100(num(ap.monthly))) : null;
    const aiLump = ap.use_cash_now !== undefined ? Math.max(0, Math.min(d1000(num(ap.use_cash_now)), d1000(Math.max(0, s.liquid - spending * 0.5)))) : null;
    const method = R.method || (['avalanche', 'snowball'].includes(ap.strategy) ? ap.strategy : (avE.interest !== null && sbE.interest !== null && sbE.interest - avE.interest < Math.max(500, avE.interest * 0.03) && !avE.stuck ? 'snowball' : 'avalanche'));
    const monthly = R.monthly ?? aiMonthly ?? engineMonthly;
    const lump = R.lump ?? aiLump ?? engineLump;
    const plan = C.repaySchedule(debts, monthly, method, lump);
    return { base, debts, s, income, spending, mins, surplus, engineMonthly, engineLump, minOnly, facts, key, ai, method, monthly, lump, plan, phases: C.repayPhases(plan) };
  }
  function repayBuilt(M) {
    const steps = [], warnings = [];
    const by = Object.fromEntries(M.debts.map((d) => [d.id, d]));
    const lumpTo = Object.entries(M.plan.lumpPaid || {}).filter(([, v]) => v > 0);
    if (lumpTo.length) steps.push(`Now: pay ${money0(M.lump)} from your bank balance to ${lumpTo.map(([id, v]) => `${by[id].name} (${money0(v)})`).join(' and ')}, keeping ${money0(Math.max(M.spending, 10000))} as a cushion.`);
    steps.push(`Every month, pay at least the minimum on each debt: ${money0(M.mins)} in all.`);
    for (const ph of M.phases.slice(0, 4)) steps.push(`${monthsFromNow(ph.from - 1)}${ph.to > ph.from ? ` to ${monthsFromNow(ph.to - 1)}` : ''}: put the rest on ${by[ph.id].name}, about ${money0(ph.monthly)} a month, until it’s cleared.`);
    const wants = Object.entries(M.base.byCategory).filter(([c]) => C.groupOfCategory(c, S.data.categories) === 'Wants').sort((a, b) => b[1] - a[1]).slice(0, 2);
    if (wants.length && M.plan.months > 3) steps.push(`Trim ${wants.map(([c, v]) => `${c} (usually ${money0(v)})`).join(' and ')} by a fifth and add the difference to this plan.`);
    if (!M.income) warnings.push('No income is recorded yet. Type your monthly income above (or add your salary as an entry) for a plan that fits.');
    else if (M.surplus < M.mins) warnings.push(`Your usual spending of ${money0(M.spending)} leaves ${money0(Math.max(0, M.surplus))} a month, less than the ${money0(M.mins)} of minimums. Cut spending or raise income, or the balances will grow.`);
    if (M.debts.some((d) => d.assumedRate)) warnings.push('Some interest rates are assumed. Add the real rate on each card or loan for an exact plan.');
    if (M.s.receivable > 0) warnings.push(`People owe you ${money0(M.s.receivable)}. Collecting it and adding it here would finish sooner.`);
    const p = M.plan;
    const headline = p.stuck ? 'At this monthly amount the debts don’t go down. Raise the monthly payment.' : `Debt-free by ${monthsFromNow(p.months - 1)}, paying ${money0(M.monthly)} a month${M.lump ? ` after using ${money0(M.lump)} of spare cash now` : ''}.`;
    return { headline, steps, warnings };
  }
  function timeline(M) {
    const p = M.plan, by = Object.fromEntries(M.debts.map((d) => [d.id, d])), items = [];
    for (const [id, v] of Object.entries(p.lumpPaid || {})) if (v > 0) items.push({ at: -1, when: 'Now', what: `Pay <b class="num">${money0(v)}</b> to ${esc(by[id].name)} from spare cash${(p.debts.find((y) => y.id === id) || {}).payoff === 0 ? '. Cleared.' : ''}` });
    for (const ph of M.phases) items.push({ at: ph.from, when: `${monthsFromNow(ph.from - 1)}${ph.to > ph.from ? ` – ${monthsFromNow(ph.to - 1)}` : ''}`, what: `Focus on <b>${esc(by[ph.id].name)}</b>, about <b class="num">${money0(ph.monthly)}</b> a month. Cleared by ${monthsFromNow(ph.to - 1)}.` });
    for (const x of p.debts) if (x.payoff && !M.phases.some((ph) => ph.id === x.id)) items.push({ at: x.payoff - 0.5, when: monthsFromNow(x.payoff - 1), what: `${esc(x.name)} cleared${x.kind === 'Pay later' ? ' (pay it in full each due date)' : ' with its minimum payments'}.` });
    return items.sort((a, b) => a.at - b.at);
  }
  function vRepay() {
    const M = repayModel();
    if (!M.debts.length) return `${empty('Nothing to repay: no balances on cards, loans or money borrowed from people.', 'Add loan or card', 'accounts')}`;
    const p = M.plan, by = Object.fromEntries(M.debts.map((d) => [d.id, d]));
    const saved = !p.stuck && !M.minOnly.stuck && M.minOnly.interest !== null ? C.r2(M.minOnly.interest - p.interest) : null;
    const sooner = !p.stuck && !M.minOnly.stuck ? M.minOnly.months - p.months : null;
    const ids = M.debts.map((d) => d.id);
    return `${aiBox(M.key, repayBuilt(M), 'repayment plan')}
      <section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Your repayment plan</h2><span class="muted">${M.base.months.length ? `Based on ${M.base.months.length} month${M.base.months.length === 1 ? '' : 's'} of entries` : 'No past months yet: set your income below'}</span></div>
        <div class="form-grid plan-inputs">
          <label class="f">Monthly income<input type="number" min="0" step="1000" data-r="income" value="${Math.round(M.income)}"></label>
          <label class="f">Pay towards debts each month<input type="number" min="0" step="500" data-r="monthly" value="${Math.round(M.monthly)}"><span class="hint">Minimums are ${money0(M.mins)}</span></label>
          <label class="f">Use spare cash now<input type="number" min="0" step="1000" data-r="lump" value="${Math.round(M.lump)}"><span class="hint">Bank and cash: ${money0(M.s.liquid)}</span></label>
          <label class="f">Order<select data-r="method"><option value="avalanche" ${M.method === 'avalanche' ? 'selected' : ''}>Highest interest first</option><option value="snowball" ${M.method === 'snowball' ? 'selected' : ''}>Smallest balance first</option></select></label>
        </div>
        ${P.repay.monthly !== undefined || P.repay.lump !== undefined || P.repay.method || P.repay.income !== undefined ? '<button class="link" data-r-reset>Go back to the suggested plan</button>' : ''}
        <div class="figs plan-figs">
          <div class="fig"><div class="fig-label">Debt-free by</div><div class="fig-value">${p.stuck ? '<span class="neg">Never</span>' : monthsFromNow(p.months - 1)}</div><div class="fig-note">${p.stuck ? (p.short ? `${money0(p.short)} short of the minimums` : 'Payments don’t cover the interest') : yrs(p.months)}</div></div>
          <div class="fig"><div class="fig-label">Interest you’ll pay</div><div class="fig-value">${p.stuck ? '—' : money0(p.interest)}</div></div>
          <div class="fig"><div class="fig-label">Saved vs minimums only</div><div class="fig-value pos">${saved !== null && saved > 0 ? money0(saved) : '—'}</div><div class="fig-note">${sooner > 0 ? `${yrs(sooner)} sooner` : M.minOnly.stuck ? 'Minimums alone never finish' : ''}</div></div>
          <div class="fig"><div class="fig-label">Total owed now</div><div class="fig-value">${money0(M.debts.reduce((a, d) => a + d.balance, 0))}</div><div class="fig-note">${M.debts.length} debt${M.debts.length === 1 ? '' : 's'}</div></div>
        </div>
        ${!p.stuck ? `<h3 class="ai-sub">Order of repayment</h3><ol class="timeline">${timeline(M).map((x) => `<li><span class="tl-when">${x.when}</span><span class="tl-what">${x.what}</span></li>`).join('')}
        </ol>
        <div class="chart" style="margin-top:16px"><canvas id="ch-repay" role="img" aria-label="Debt left each month, this plan against paying only minimums"></canvas></div>
        <details style="margin-top:12px"><summary>Month by month</summary><div class="table-wrap"><table class="ledger"><thead><tr><th>Month</th>${ids.map((id) => `<th class="amt">${esc(by[id].name)}</th>`).join('')}<th class="amt">Total paid</th><th class="amt">Still owed</th></tr></thead><tbody>
          ${p.schedule.slice(0, 36).map((r) => `<tr><td>${monthsFromNow(r.month - 1)}</td>${ids.map((id) => `<td class="amt">${r.pays[id] ? money0(r.pays[id]) : '—'}</td>`).join('')}<td class="amt">${money0(Object.values(r.pays).reduce((a, b) => a + b, 0))}</td><td class="amt">${money0(r.left)}</td></tr>`).join('')}
        </tbody></table></div></details>` : ''}
      </section>
      <section class="panel"><div class="panel-head"><h2>What’s in the plan</h2><span class="muted">Click a card or loan to set its real rate and minimum</span></div><div class="table-wrap"><table class="ledger"><thead><tr><th>Debt</th><th class="amt">Owed</th><th class="amt">Interest</th><th class="amt">Minimum a month</th><th>Cleared</th></tr></thead><tbody>
        ${M.debts.map((d) => { const x = p.debts.find((y) => y.id === d.id); return `<tr ${d.kind === 'Borrowed' ? '' : `class="clickable" data-edit="accounts:${d.id}"`}><td>${esc(d.name)}<span class="sub">${d.kind === 'Borrowed' ? `Borrowed${d.due_date ? `, due ${fdate(d.due_date)}` : ''}` : d.kind}</span></td><td class="amt">${money0(d.balance)}</td>
          <td class="amt">${(d.rate * 100).toFixed(1)}%${d.assumedRate ? '<span class="sub">assumed</span>' : ''}</td><td class="amt">${money0(d.min)}${d.assumedMin ? '<span class="sub">assumed</span>' : ''}</td><td>${x && x.payoff !== null ? (x.payoff === 0 ? 'Now' : monthsFromNow(x.payoff - 1)) : '—'}</td></tr>`; }).join('')}
      </tbody></table></div></section>`;
  }
  function afterRepay() {
    const M = repayModel();
    if (!M.debts.length) return;
    $$('[data-r]').forEach((el) => el.addEventListener('change', () => { const k = el.dataset.r; P.repay[k] = k === 'method' ? el.value : num(el.value); render(); }));
    const rs = $('[data-r-reset]'); if (rs) rs.addEventListener('click', () => { P.repay = {}; render(); });
    if ($('#ch-repay')) {
      const a = [M.plan.schedule.length ? C.r2(M.debts.reduce((x, d) => x + d.balance, 0) - M.lump) : 0].concat(M.plan.schedule.map((r) => r.left));
      const b = [C.r2(M.debts.reduce((x, d) => x + d.balance, 0))].concat(M.minOnly.schedule.map((r) => r.left));
      const n = Math.min(Math.max(a.length, b.length), 120);
      chart('ch-repay', { type: 'line', data: { labels: Array.from({ length: n }, (_, i) => (i % 3 === 0 ? monthsFromNow(i) : '')), datasets: [
        { label: 'This plan', data: a.slice(0, n), borderColor: '#E3B55B', backgroundColor: '#E3B55B', pointRadius: 0, tension: 0.2 },
        { label: 'Minimums only', data: b.slice(0, n), borderColor: '#6F6E6A', backgroundColor: '#6F6E6A', borderDash: [4, 4], pointRadius: 0, tension: 0.2 }] },
        options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom' }, tooltip: tipMoney }, scales: { y: { ticks: { callback: rupeeTick } }, x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 0 } } } } });
    }
    if (AI.status && AI.status.enabled && !cached(M.key) && !AI.errors[M.key]) askAI('repay', M.facts, M.key);
    const rf = $('[data-ai-refresh]'); if (rf) rf.addEventListener('click', () => { delete AI.results[M.key]; try { localStorage.removeItem('tu-ai-' + M.key); } catch (e) { /* */ } P.repay = {}; askAI('repay', M.facts, M.key, true); render(); });
  }

  // ---------- Goal plan ----------
  function goalModel() {
    const goals = S.data.goals || [];
    const G = P.goal;
    const g = goals.find((x) => x.id === G.id) || goals.find((x) => C.goalProgress(x, S.data.investments, today()).total < num(x.target)) || goals[0];
    if (!g) return null;
    const base = C.planBaseline(S.data, today());
    const prog = C.goalProgress(g, S.data.investments, today());
    const left = C.r2(Math.max(0, num(g.target) - prog.total));
    const dflt = g.target_date && g.target_date > today() ? g.target_date : C.iso(C.addMonths(new Date(), 12));
    const date = G.id === g.id && G.date ? G.date : dflt;
    const months = Math.max(1, C.monthsBetween(today(), date) + 1);
    const need = C.r2(left / months);
    const income = G.income ?? base.income;
    const debts = C.debtList(S.data, today());
    const emiInSpending = num(base.byCategory.EMI);
    const reserveDefault = Math.max(0, r100(debts.filter((d) => d.kind !== 'Pay later').reduce((a, d) => a + d.min, 0) - emiInSpending));
    const reserve = G.reserve ?? reserveDefault;
    const facts = {
      today: today(), goal: { name: g.name, target: num(g.target), saved_so_far: prog.total, left, target_date: date, months_left: months, needed_a_month: need },
      income, spending: Object.fromEntries(Object.entries(base.byCategory).map(([c, v]) => [c, { usual_a_month: v, group: C.groupOfCategory(c, S.data.categories) }])), months_of_history: base.months.length,
      reserve_for_debts: reserve,
    };
    const draft = C.goalBudget({ income, byCategory: base.byCategory, categories: S.data.categories, need, reserve });
    facts.engine = { saving: draft.saving, short_by: draft.short, limits: Object.fromEntries(draft.lines.map((l) => [l.category, l.plan])) };
    const key = 'goal-' + hash(facts);
    const ai = AI.status && AI.status.enabled ? cached(key) : null;
    const ap = ai ? ai.plan : {};
    const overrides = (ap.limits || []).map((x) => ({ category: x.category, limit: num(x.limit), reason: x.reason })).concat(Object.entries(G.edits && G.edits.key === key ? G.edits.v : {}).map(([category, limit]) => ({ category, limit, reason: 'Set by you' })));
    const plan = C.goalBudget({ income, byCategory: base.byCategory, categories: S.data.categories, need, reserve, overrides });
    if (num(ap.monthly_saving) && !(G.edits && G.edits.key === key)) plan.saving = Math.min(plan.saving + plan.spare, Math.max(plan.saving, Math.min(num(ap.monthly_saving), need)));
    plan.spare = C.r2(Math.max(0, income - plan.spend - reserve - plan.saving));
    const reachMonths = plan.saving > 0 ? Math.max(1, Math.ceil(left / plan.saving - 1e-6)) : null;
    return { goals, g, base, prog, left, date, months, need, income, reserve, facts, key, ai, ap, plan, reachMonths };
  }
  function goalBuilt(M) {
    const p = M.plan, steps = [], warnings = [];
    const cuts = p.lines.filter((l) => l.change < -50).sort((a, b) => a.change - b.change);
    if (M.left <= 0) return { headline: `${M.g.name} is already reached.`, steps: [], warnings: [] };
    steps.push(`On payday, move ${money0(p.saving)} into ${M.g.account_id ? 'the goal’s account' : 'a separate savings account or FD'} for ${M.g.name} before spending anything.`);
    if (cuts.length) steps.push(`Spend less on ${cuts.slice(0, 3).map((l) => `${l.category} (${money0(l.usual)} → ${money0(l.plan)})`).join(', ')}.`);
    if (M.reserve > 0) steps.push(`Keep ${money0(M.reserve)} a month for card and loan repayments.`);
    steps.push('Apply this as your budget so Tally Up warns you at 75%, 90% and 100% of each limit.');
    if (p.spare > 0) steps.push(`${money0(p.spare)} a month is left over: add it to the goal to finish sooner, or keep it as a buffer.`);
    if (!p.reachable) warnings.push(`Even after trimming, this budget frees ${money0(p.saving)} of the ${money0(M.need)} needed each month. At this pace you’d reach it around ${M.reachMonths ? monthsFromNow(M.reachMonths - 1) : 'never'}; move the date or raise income.`);
    if (!M.base.months.length) warnings.push('There are no past entries yet, so the budget has no categories. Add a month of spending for a full budget.');
    const headline = p.reachable ? `Save ${money0(p.saving)} a month and ${M.g.name} is reached by ${fdate(M.date)}.` : `${M.g.name} needs ${money0(M.need)} a month; this budget can free ${money0(p.saving)}.`;
    return { headline, steps, warnings };
  }
  function vGoal() {
    const M = goalModel();
    if (!M) return empty('Add a goal first, like an emergency fund, a trip or a down payment. Then come back for a full budget to reach it.', 'Add goal', 'goals');
    const p = M.plan, ap = M.ap || {};
    const total = C.r2(p.spend + M.reserve + p.saving + p.spare);
    return `<div class="row plan-goal-pick"><label class="f">Goal<select data-g="id">${M.goals.map((x) => `<option value="${x.id}" ${x.id === M.g.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
        <label class="f">Reach it by<input type="date" data-g="date" value="${M.date}" min="${today()}"></label>
        <label class="f">Monthly income<input type="number" min="0" step="1000" data-g="income" value="${Math.round(M.income)}"></label>
        <label class="f">Kept for repayments<input type="number" min="0" step="500" data-g="reserve" value="${Math.round(M.reserve)}"></label></div>
      ${aiBox(M.key, goalBuilt(M), 'budget')}
      ${M.ai && ap.date_ok === false && ap.suggested_date ? `<div class="banner" style="margin-bottom:16px">AI suggests a realistic date of <b>${fdate(ap.suggested_date)}</b>. <button class="link" data-g-date="${esc(ap.suggested_date)}">Use this date</button></div>` : ''}
      <section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>${esc(M.g.name)}</h2><span class="muted">${money0(M.prog.total)} of ${money0(M.g.target)} saved</span></div>
        <div class="figs plan-figs">
          <div class="fig"><div class="fig-label">Save each month</div><div class="fig-value ${p.reachable ? 'pos' : ''}">${money0(p.saving)}</div><div class="fig-note">${money0(M.need)} needed</div></div>
          <div class="fig"><div class="fig-label">Reached by</div><div class="fig-value">${M.left <= 0 ? 'Done' : M.reachMonths ? monthsFromNow(M.reachMonths - 1) : '<span class="neg">Not at this budget</span>'}</div><div class="fig-note">Target ${fdate(M.date)}</div></div>
          <div class="fig"><div class="fig-label">Spending budget</div><div class="fig-value">${money0(p.spend)}</div><div class="fig-note">Usually ${money0(M.base.expense)}</div></div>
          <div class="fig"><div class="fig-label">Left over</div><div class="fig-value">${money0(p.spare)}</div></div>
        </div></section>
      <section class="panel"><div class="panel-head"><h2>Your monthly budget</h2><div class="row">${bookRole() === 'viewer' ? '' : '<button class="btn" data-apply>Use as my budget</button>'}</div></div>
        <div class="table-wrap"><table class="ledger plan-table"><thead><tr><th>Where the money goes</th><th class="amt">Usually</th><th class="amt">Plan</th><th class="amt">Change</th><th>Why</th></tr></thead><tbody>
          ${p.lines.map((l) => `<tr><td>${esc(l.category)}<span class="sub">${l.group}${l.protected ? ', kept' : ''}</span></td><td class="amt">${money0(l.usual)}</td>
            <td class="amt"><input type="number" min="0" step="100" value="${l.plan}" data-limit="${esc(l.category)}" aria-label="Plan for ${esc(l.category)}" style="width:110px;text-align:right"></td>
            <td class="amt ${l.change < 0 ? 'pos' : l.change > 0 ? 'neg' : ''}">${l.change ? (l.change > 0 ? '+' : '−') + money0(Math.abs(l.change)) : '—'}</td><td class="muted" style="font-size:13px">${typeof l.ai === 'string' ? esc(l.ai) : l.change < 0 ? (l.group === 'Wants' ? 'Trimmed: a want' : 'Small trim') : ''}</td></tr>`).join('')}
          <tr class="plan-goal-row"><td><b>Save for ${esc(M.g.name)}</b></td><td class="amt">—</td><td class="amt"><b>${money0(p.saving)}</b></td><td></td><td class="muted" style="font-size:13px">${M.ai ? 'Amount set with AI' : ''}</td></tr>
          ${M.reserve ? `<tr><td>Card and loan repayments</td><td class="amt">—</td><td class="amt">${money0(M.reserve)}</td><td></td><td></td></tr>` : ''}
          ${p.spare ? `<tr><td>Left over</td><td class="amt">—</td><td class="amt">${money0(p.spare)}</td><td></td><td class="muted" style="font-size:13px">Buffer, or add to the goal</td></tr>` : ''}
        </tbody><tfoot><tr><td>Total</td><td class="amt">${money0(M.base.expense)}</td><td class="amt">${money0(total)}</td><td></td><td class="muted">Income ${money0(M.income)}</td></tr></tfoot></table></div>
        <p class="hint" style="margin-top:10px">Change any limit and the goal saving updates. “Use as my budget” sets these limits on the Budget page.</p></section>`;
  }
  function afterGoal() {
    const M = goalModel(); if (!M) return;
    $$('[data-g]').forEach((el) => el.addEventListener('change', () => { const k = el.dataset.g; if (k === 'id') { P.goal = { id: el.value }; } else P.goal[k] = k === 'date' ? el.value : num(el.value); render(); }));
    const ud = $('[data-g-date]'); if (ud) ud.addEventListener('click', () => { P.goal.date = ud.dataset.gDate; P.goal.id = M.g.id; render(); });
    $$('[data-limit]').forEach((el) => el.addEventListener('change', () => {
      const cur = P.goal.edits && P.goal.edits.key === M.key ? P.goal.edits.v : {};
      P.goal.edits = { key: M.key, v: { ...cur, [el.dataset.limit]: num(el.value) } }; P.goal.id = M.g.id; render();
    }));
    const ap = $('[data-apply]'); if (ap) ap.addEventListener('click', async () => {
      const lines = M.plan.lines; if (!lines.length) return toast('No categories to budget yet');
      if (!confirm(`Set ${lines.length} monthly limits on your Budget page? Existing limits for these categories are replaced.`)) return;
      ap.disabled = true;
      try {
        for (const l of lines) {
          const b = (S.data.budgets || []).find((x) => x.category === l.category);
          if (b) { if (num(b.monthly_limit) !== l.plan) await store.update('budgets', b.id, { monthly_limit: l.plan }); }
          else await store.insert('budgets', { category: l.category, monthly_limit: l.plan });
        }
        toast('Budget set'); reload();
      } catch (e) { ap.disabled = false; fail(e); }
    });
    if (AI.status && AI.status.enabled && !cached(M.key) && !AI.errors[M.key] && M.left > 0) askAI('goal', M.facts, M.key);
    const rf = $('[data-ai-refresh]'); if (rf) rf.addEventListener('click', () => { delete AI.results[M.key]; try { localStorage.removeItem('tu-ai-' + M.key); } catch (e) { /* */ } P.goal.edits = null; askAI('goal', M.facts, M.key, true); render(); });
  }

  // ---------- page ----------
  T.views.planner = function () {
    const q = (location.hash.split('?')[1] || ''); const t = new URLSearchParams(q).get('tab'); if (t && ['repay', 'goal'].includes(t)) P.tab = t;
    if (AI.status === null && store.aiStatus) { AI.status = undefined; aiStatus().then(() => { if (S.route === 'planner') render(); }); }
    const on = AI.status && AI.status.enabled;
    const tabs = [['repay', 'Repay loans & dues'], ['goal', 'Plan for a goal']];
    main(head('AI planner', on ? 'Plans made by AI from your own entries: how to clear what you owe, and a full budget to reach a goal.' : 'Plans made from your own entries: how to clear what you owe, and a full budget to reach a goal.',
      `<span class="ai-pill ${on ? 'on' : ''}">${on ? 'AI on' : AI.status === undefined ? 'Checking AI…' : 'AI off'}</span>`) +
      `<div class="tabs" role="tablist" style="margin-bottom:18px">${tabs.map(([k, l]) => `<button class="tab ${P.tab === k ? 'on' : ''}" data-ptab="${k}" role="tab" aria-selected="${P.tab === k}">${l}</button>`).join('')}</div>` +
      (P.tab === 'goal' ? vGoal() : vRepay()));
    $$('[data-ptab]').forEach((b) => b.addEventListener('click', () => { P.tab = b.dataset.ptab; if (location.hash.includes('?')) location.hash = '#/planner'; else render(); }));
    const su = $('[data-ai-setup]'); if (su) su.addEventListener('click', aiSetupDialog);
    if (AI.status !== undefined) { if (P.tab === 'goal') afterGoal(); else afterRepay(); }
  };
  T.aiSetupDialog = aiSetupDialog;
})();
