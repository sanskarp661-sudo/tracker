/* TallyUp — the Overview (hero, insights, charts) and Quick add. */
(function () {
  const T = window.TU;
  const { S, C, store, $, $$, esc, money, money0, pct, fdate, fmonth, acctName, live, acctOpts, catOpts, today, thisMonth, toast, fail, reload, render,
    openForm, main, meter, chart, PALETTE, rupeeTick, tipMoney, MONTHS } = T;
  const num = C.num;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- category icons ----------
  const ICONS = { 'Food & Dining': '🍽️', Groceries: '🛒', 'Fuel & Transport': '⛽', Shopping: '🛍️', 'Bills & Utilities': '💡', Rent: '🏠', Health: '💊', Entertainment: '🎬',
    Travel: '✈️', Education: '🎓', 'Personal Care': '💆', EMI: '🏦', Subscriptions: '🔁', 'Gifts & Donations': '🎁', Business: '💼', 'Other Expense': '🧾', Salary: '💰',
    'Business Income': '📈', Interest: '🏛️', 'Cashback & Rewards': '🎉', 'Other Income': '➕', 'Transfer / Payment': '↔️', Investment: '📊', Uncategorised: '•' };
  T.catIcon = (c) => ICONS[c] || '🏷️';

  // ---------- count-up animation for big figures ----------
  function countUp(el, to, fmt) {
    if (!el) return;
    if (reduced() || document.body.classList.contains('privacy')) { el.textContent = fmt(to); return; }
    const start = performance.now(), dur = 1100;
    const step = (t) => { const k = Math.min(1, (t - start) / dur), e = 1 - Math.pow(1 - k, 4); el.textContent = fmt(to * e); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  // ---------- sparkline (SVG) ----------
  function sparkline(values) {
    if (values.length < 2) return '';
    const W = 260, H = 64, min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
    const pts = values.map((v, i) => [i * (W / (values.length - 1)), H - 6 - ((v - min) / span) * (H - 14)]);
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    const up = values[values.length - 1] >= values[0];
    const c = up ? '#4ADE9B' : '#FF6B7A';
    const last = pts[pts.length - 1];
    return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Net worth over the last ${values.length} months, ${up ? 'rising' : 'falling'}">
      <defs><linearGradient id="spk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity=".35"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs>
      <path d="${d} L${W} ${H} L0 ${H} Z" fill="url(#spk)"/><path d="${d}" fill="none" stroke="${c}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
      <circle cx="${last[0]}" cy="${last[1]}" r="3.5" fill="${c}"/></svg>`;
  }


  // =====================================================================
  // Cards & loans (like the old Sheets canvas): one tile per credit card with its bill, plus EMIs and loans
  // =====================================================================
  const CARD_SKINS = [
    'linear-gradient(135deg,#2B2B31 0%,#141417 55%,#0B0B0D 100%)', 'linear-gradient(135deg,#3A2E14 0%,#1A150B 60%,#0E0B06 100%)',
    'linear-gradient(135deg,#13324A 0%,#0C1C2B 60%,#070F17 100%)', 'linear-gradient(135deg,#3D1620 0%,#200B11 60%,#120609 100%)',
    'linear-gradient(135deg,#123B2E 0%,#0A2119 60%,#06130E 100%)', 'linear-gradient(135deg,#2E1F47 0%,#1A1129 60%,#0E0917 100%)'];
  // Card finishes the owner can pick in Accounts, so a tile looks like their real card (colour only, no bank artwork).
  const CARD_COLORS = {
    'Matte black': 'linear-gradient(135deg,#2A2A2F 0%,#141417 55%,#09090B 100%)', 'Metal grey': 'linear-gradient(135deg,#5B5F66 0%,#34373C 55%,#1E2024 100%)',
    'Silver': 'linear-gradient(135deg,#8E949C 0%,#5D636B 55%,#3A3F45 100%)', 'Gold': 'linear-gradient(135deg,#8A6A2B 0%,#5A441A 55%,#2E230D 100%)',
    'Rose gold': 'linear-gradient(135deg,#8F5E5A 0%,#5C3936 55%,#311E1C 100%)', 'Navy': 'linear-gradient(135deg,#1B3558 0%,#10223B 55%,#081322 100%)',
    'Royal blue': 'linear-gradient(135deg,#2346A0 0%,#162E6B 55%,#0B1A3F 100%)', 'Sky blue': 'linear-gradient(135deg,#2E7FB8 0%,#1C5480 55%,#0E2F4A 100%)',
    'Teal': 'linear-gradient(135deg,#136B6B 0%,#0C4646 55%,#062727 100%)', 'Emerald': 'linear-gradient(135deg,#17694B 0%,#0E4532 55%,#07261C 100%)',
    'Burgundy': 'linear-gradient(135deg,#6B1A2B 0%,#46101C 55%,#26080F 100%)', 'Red': 'linear-gradient(135deg,#B3242E 0%,#7A161E 55%,#430B10 100%)',
    'Orange': 'linear-gradient(135deg,#C2561A 0%,#843910 55%,#481E08 100%)', 'Purple': 'linear-gradient(135deg,#4B2A7A 0%,#311B52 55%,#1B0E2E 100%)',
    'Pink': 'linear-gradient(135deg,#A63A72 0%,#70264D 55%,#3D142A 100%)', 'White pearl': 'linear-gradient(135deg,#E9E6DF 0%,#C9C5BC 55%,#A29E95 100%)',
    'Midnight': 'linear-gradient(135deg,#1C1D24 0%,#0E0F14 60%,#050507 100%)', 'Midnight pink': 'linear-gradient(120deg,#16121A 0%,#2A1020 45%,#C2185B 100%)',
    'Midnight neon': 'linear-gradient(120deg,#0B0E1C 0%,#122A6E 40%,#6A1E8C 70%,#C21F4A 100%)', 'Aurora': 'linear-gradient(160deg,#1E4FD8 0%,#4A2FB8 45%,#8E3FA8 75%,#D46A9E 100%)',
    'Silver fade': 'linear-gradient(90deg,#C9CDD2 0%,#8E9399 30%,#2A2B2F 62%,#0A0A0C 100%)', 'Black diagonal': 'linear-gradient(135deg,#3A3B40 0%,#2A2B30 49.5%,#141417 50.5%,#0B0B0D 100%)' };
  T.CARD_COLORS = CARD_COLORS;
  // a card design the owner uploaded sits under a dark fade so the text stays readable
  // Tally Up card face: an original design in the site's style, made for every card
  const GUESS_COLOR = [[/my ?zone/i, 'Midnight pink'], [/flipkart/i, 'Midnight neon'], [/coral/i, 'Orange'], [/amazon/i, 'Teal'], [/travel ?one/i, 'Black diagonal'],
    [/anytime/i, 'Red'], [/wow|idfc/i, 'Silver fade'], [/rbl/i, 'Aurora'], [/axis/i, 'Burgundy'], [/hsbc/i, 'Matte black'], [/icici/i, 'Orange'], [/hdfc/i, 'Navy'],
    [/sbi/i, 'Sky blue'], [/kotak/i, 'Red'], [/yes ?bank/i, 'Royal blue'], [/onecard/i, 'Metal grey'], [/au /i, 'Orange']];
  const CARD_STYLES = ['Rosette', 'Waves', 'Split', 'Arcs'];
  T.CARD_STYLES = CARD_STYLES;
  const hashOf = (t) => { let h = 0; for (const ch of String(t)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
  const faceColor = (a) => a.card_color || (GUESS_COLOR.find(([re]) => re.test(a.name)) || [])[1] || Object.keys(CARD_COLORS)[hashOf(a.name) % 15];
  const faceStyle = (a) => (CARD_STYLES.includes(a.card_style) ? a.card_style : CARD_STYLES[hashOf(a.name + a.id) % CARD_STYLES.length]);
  const PATTERNS = {};
  const pattern = (st) => {
    if (PATTERNS[st]) return PATTERNS[st];
    let g = '';
    if (st === 'Rosette') {
      for (let i = 0; i < 36; i++) { const t = (i / 36) * Math.PI * 2; g += `<circle cx="${(246 + 20 * Math.cos(t)).toFixed(1)}" cy="${(64 + 20 * Math.sin(t)).toFixed(1)}" r="66"/>`; }
      g = `<g stroke-opacity=".32">${g}</g><circle cx="246" cy="64" r="94" stroke-opacity=".5"/>`;
    } else if (st === 'Waves') {
      for (let i = 0; i < 16; i++) { let d = ''; for (let x = -10; x <= 330; x += 10) d += `${x === -10 ? 'M' : 'L'}${x},${(70 + i * 7 + 16 * Math.sin(x / 46 + i * 0.22)).toFixed(1)}`; g += `<path d="${d}"/>`; }
      g = `<g stroke-opacity=".3">${g}</g>`;
    } else if (st === 'Split') {
      g = `<path d="M178 0H320V202H96Z" fill="#000" fill-opacity=".32" stroke="none"/><path d="M178 0L96 202" stroke-opacity=".7"/><path d="M190 0L108 202" stroke-opacity=".25"/>`;
    } else {
      for (let r = 40; r < 400; r += 11) g += `<circle cx="-10" cy="212" r="${r}"/>`;
      g = `<g stroke-opacity=".22">${g}</g>`;
    }
    return (PATTERNS[st] = `<svg class="tf-pat" viewBox="0 0 320 202" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g fill="none" stroke="#E3B55B" stroke-width=".6">${g}</g></svg>`);
  };
  const BANKS = [[/axis/i, 'AXIS BANK'], [/hsbc/i, 'HSBC'], [/rbl/i, 'RBL BANK'], [/idfc/i, 'IDFC FIRST'], [/amazon/i, 'Amazon Pay'], [/icici/i, 'ICICI Bank'], [/hdfc/i, 'HDFC BANK'],
    [/sbi/i, 'SBI Card'], [/kotak/i, 'Kotak'], [/yes ?bank/i, 'YES BANK'], [/indusind/i, 'IndusInd Bank'], [/au /i, 'AU Bank'], [/onecard/i, 'OneCard'], [/flipkart/i, 'Flipkart'],
    [/slice/i, 'slice'], [/simpl/i, 'Simpl'], [/lazypay/i, 'LazyPay'], [/bob|baroda/i, 'Bank of Baroda'], [/amex|american express/i, 'American Express']];
  const bankName = (a) => (BANKS.find(([re]) => re.test(a.name)) || [])[1] || String(a.name).split(/\s+/)[0];
  const shortName = (n) => String(n).replace(/\s+(cc|credit card)$/i, '');
  const faceHTML = (a) => {
    const col = faceColor(a), light = isLight(col), kind = guessKind(a), net = guessNetwork(a), plastic = kind === 'Credit card';
    return `<div class="tface${light ? ' light' : ''}${LEFT_LIGHT.includes(col) ? ' left-light' : ''}" style="background:${CARD_COLORS[col]}">${pattern(faceStyle(a))}
      <div class="tf-top">${a.bank_logo && store.fileUrl ? `<img class="tf-logo" src="${esc(store.fileUrl(a.bank_logo))}" alt="${esc(bankName(a))}">` : `<span class="tf-brand">${esc(bankName(a))}</span>`}<span class="tf-kind">${esc(kind)}</span></div>
      ${plastic ? '<div class="tf-mid"><span class="tf-chip" aria-hidden="true"></span><svg class="tf-tap" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 7a7 7 0 0 1 0 10M12 5a10 10 0 0 1 0 14M16 3a13 13 0 0 1 0 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></div>' : '<div class="tf-mid"></div>'}
      <div class="tf-name">${esc(shortName(a.name))}</div>
      <div class="tf-bot"><span class="tf-num">${a.last4 ? `•••• ${esc(a.last4)}` : '•••• ••••'}</span>${net ? `<span class="tf-net tf-${net.toLowerCase()}">${esc(net === 'Mastercard' ? 'mastercard' : net === 'Visa' ? 'VISA' : net)}</span>` : ''}</div></div>`;
  };
  const cardArt = (a, cls) => (a.card_image && store.fileUrl ? `<div class="${cls} cc-img" style="background:url('${store.fileUrl(a.card_image)}') center / cover no-repeat"></div>` : `<div class="${cls}">${faceHTML(a)}</div>`);
  T.cardFace = faceHTML;
  const cardBg = (a) => (a.card_image && store.fileUrl ? `url('${store.fileUrl(a.card_image)}') center / cover no-repeat` : skin(a.name, a.card_color));
  const lightBg = (a) => !a.card_image && isLight(a.card_color);
  const skin = (name, color) => { if (color && CARD_COLORS[color]) return CARD_COLORS[color]; let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return CARD_SKINS[h % CARD_SKINS.length]; };
  const isLight = (color) => color === 'White pearl' || color === 'Silver';
  const LEFT_LIGHT = ['Silver fade'];
  const guessNetwork = (a) => a.network || (/rupay/i.test(a.name) ? 'RuPay' : /flipkart/i.test(a.name) ? 'Visa' : /my ?zone|travel ?one|wow/i.test(a.name) ? 'Mastercard' : /visa/i.test(a.name) ? 'Visa' : /master/i.test(a.name) ? 'Mastercard' : /amex|american express/i.test(a.name) ? 'Amex' : /diners/i.test(a.name) ? 'Diners' : '');
  const guessKind = (a) => a.card_kind || (/pay ?later|postpaid|simpl|lazypay/i.test(a.name) ? 'Pay later' : /anytime|credit line|flexi/i.test(a.name) ? 'Credit line' : 'Credit card');
  const cardMeta = (a, compact) => { const n = guessNetwork(a), k = guessKind(a); return `<span class="cc-meta">${compact && n ? '' : esc(k)}${n ? `<span class="cc-net">${esc(n)}</span>` : ''}</span>`; };
  const nextDueFromDay = (day) => {
    if (!day) return null;
    const t = new Date(); t.setHours(0, 0, 0, 0);
    const mk = (y, m) => new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()));
    let d = mk(t.getFullYear(), t.getMonth()); if (d < t) d = mk(t.getFullYear(), t.getMonth() + 1);
    return C.iso(d);
  };
  function cardsAndLoans(s) {
    const cards = live().filter((a) => a.type === 'Credit');
    const loans = live().filter((a) => a.type === 'Loan');
    const emis = (S.data.recurring || []).filter((r) => r.kind === 'EMI').map((r) => ({ r, v: C.recurringView(r, today()) })).filter((x) => !x.v.ended);
    if (!cards.length && !loans.length && !emis.length) return '';
    const tag = (st) => `<span class="tag ${st === 'Paid' ? 'green' : st === 'Overdue' ? 'red' : st === 'Due' || st === 'Minimum paid' ? 'amber' : ''}">${st}</span>`;
    // one tile per limit: cards that share a limit are shown together
    const groupsMap = new Map();
    for (const a of cards) { const c = s.credit.cards[a.id] || {}; const k = c.shared ? 'g:' + c.group : 'a:' + a.id; if (!groupsMap.has(k)) groupsMap.set(k, { c, cards: [] }); groupsMap.get(k).cards.push(a); }
    const latestBill = (a) => { const bills = (S.data.card_bills || []).filter((b) => b.account_id === a.id).sort((x, y) => String(y.statement_month || y.due_date || '').localeCompare(String(x.statement_month || x.due_date || ''))); const bill = bills[0]; return bill ? { bill, bv: C.billView(bill, today()) } : null; };
    const tiles = [...groupsMap.values()].map(({ c, cards: list }) => {
      const shared = list.length > 1;
      const owed = list.reduce((x, a) => x + s.balances[a.id], 0);
      const parts = list.map((a) => ({ a, owed: s.balances[a.id], lb: latestBill(a) }));
      const dueDates = parts.map((p) => (p.lb && p.lb.bv.status !== 'Paid' && p.lb.bill.due_date ? p.lb.bill.due_date : nextDueFromDay(p.a.due_day))).filter(Boolean).sort();
      const payable = parts.filter((p) => p.lb && p.lb.bv.pending > 0 && !['Paid', 'Add statement'].includes(p.lb.bv.status));
      const limitRow = c.limit ? `<div class="cc-limit"><span>${money0(c.available)} free of ${money0(c.limit)}${shared ? ' · shared' : ''}</span><span>${pct(c.utilisation)}</span></div>${meter(c.utilisation, 0.3, 0.7)}` : '<div class="cc-limit"><span class="muted">No limit set</span></div>';
      const foot = `<div class="cc-foot"><span>${dueDates.length ? `Due ${fdate(dueDates[0])}` : 'Set a due day'}${!shared && list[0].last4 ? ` · •••• ${esc(list[0].last4)}` : ''}</span>
          ${payable.length ? `<button class="btn small" data-paybill="${payable[0].lb.bill.id}">Pay</button>` : ''}</div>`;
      if (shared) {
        // stacked card faces: the one with more owed sits in front
        const faces = parts.slice().sort((x, y) => y.owed - x.owed).slice(0, 3);
        const face = (p, i) => `<div class="face face-${i}${lightBg(p.a) ? ' light' : ''}${p.a.card_image ? ' has-img' : ''}" style="background:${cardBg(p.a)}" data-cc="${p.a.id}">
            <div class="face-top"><span class="cc-name">${esc(p.a.name)}</span>${i === 0 ? cardMeta(p.a, true) : ''}</div>
            ${i === 0 ? `<div class="face-mid"><div class="cc-chip" aria-hidden="true"></div>${p.lb && p.lb.bv.status !== 'Add statement' ? tag(p.lb.bv.status) : ''}</div>` : ''}
            <div class="face-amt num ${p.owed > 0 ? '' : 'pos'}">${money0(Math.max(p.owed, 0))}</div></div>`;
        {
          // real card pictures fanned out, with each card's amount listed under them
          const pic = (p, i) => cardArt(p.a, `pic pic-${i}" data-cc="${p.a.id}" title="${esc(p.a.name)}`);
          return `<article class="cc cc-shared" tabindex="0" aria-label="${esc(list.map((a) => a.name).join(' and '))}, shared limit">
          <div class="pics pics-${faces.length}">${faces.map(pic).reverse().join('')}</div>
          <div class="pic-list">${faces.map((p) => `<div class="pic-row" data-cc="${p.a.id}"><span class="cc-name">${esc(p.a.name)}</span>${p.lb && p.lb.bv.status !== 'Add statement' ? tag(p.lb.bv.status) : ''}<span class="num ${p.owed > 0 ? '' : 'pos'}">${money0(Math.max(p.owed, 0))}</span></div>`).join('')}</div>
          <div class="shared-sum"><span class="cc-label">Owed together</span><span class="cc-amt-sm num">${money0(Math.max(owed, 0))}</span></div>
          ${limitRow}${foot}</article>`;
        }
        return `<article class="cc cc-shared" tabindex="0" aria-label="${esc(list.map((a) => a.name).join(' and '))}, shared limit">
          <div class="stack stack-${faces.length}">${faces.map(face).reverse().join('')}</div>
          <div class="shared-sum"><span class="cc-label">Owed together</span><span class="cc-amt-sm num">${money0(Math.max(owed, 0))}</span></div>
          ${limitRow}${foot}</article>`;
      }
      const a = list[0], p = parts[0];
      const billLine = p.lb && p.lb.bv.status !== 'Add statement'
        ? `<div class="cc-bill"><span>Bill <b class="num">${money0(p.lb.bill.statement_amount)}</b>${p.lb.bv.pending && p.lb.bv.status !== 'Paid' ? ` · <b class="num">${money0(p.lb.bv.pending)}</b> left` : ''}</span>${tag(p.lb.bv.status)}</div>`
        : '<div class="cc-bill"><span class="muted">No statement added yet</span></div>';
      return `<article class="cc has-img" data-cc="${a.id}" tabindex="0" aria-label="${esc(a.name)} card">
        ${cardArt(a, 'cc-art')}
        <div class="cc-top"><span class="cc-name">${esc(a.name)}</span></div>
        <div class="cc-label">Outstanding</div><div class="cc-amt num ${owed > 0 ? '' : 'pos'}">${money0(Math.max(owed, 0))}${owed < 0 ? `<span class="cc-credit"> + ${money0(-owed)} credit</span>` : ''}</div>
        ${limitRow}${billLine}${foot}</article>`;
    }).join('');
    const loanRows = loans.map((a) => {
      const bal = s.balances[a.id], rate = C.num(a.interest_rate), emi = C.num(a.min_payment);
      const am = bal > 0 && rate && emi ? C.amortize(bal, rate, emi, 0, 0) : null;
      return `<tr class="clickable" data-edit="accounts:${a.id}"><td><span class="cat-ico" aria-hidden="true">🏦</span>${esc(a.name)}<span class="sub" style="margin-left:40px">Loan${rate ? ` · ${(rate * 100).toFixed(2)}%` : ''}</span></td>
        <td class="amt">${emi ? money0(emi) : '—'}<span class="sub">a month</span></td><td class="amt">${am && !am.neverEnds ? am.months : '—'}<span class="sub">months left</span></td><td class="amt">${money0(bal)}<span class="sub">outstanding</span></td></tr>`;
    }).join('');
    const emiRows = emis.sort((x, y) => (x.v.next || '9').localeCompare(y.v.next || '9')).map(({ r, v }) => {
      const total = r.start_date && r.end_date ? Math.max(1, C.monthsBetween(r.start_date, r.end_date) + 1) : null;
      const done = total && v.monthsLeft !== null ? Math.max(0, total - v.monthsLeft) : null;
      return `<tr class="clickable" data-edit="recurring:${r.id}"><td><span class="cat-ico" aria-hidden="true">💳</span>${esc(r.name)}<span class="sub" style="margin-left:40px">${esc(acctName(r.account_id) || 'EMI')}${v.next ? ` · next ${fdate(v.next)}` : ''}</span>
        ${total ? `<div style="margin:6px 0 0 40px">${meter(done / total, 2, 2)}</div>` : ''}</td>
        <td class="amt">${money0(r.amount)}<span class="sub">${esc(r.frequency === 'Monthly' || !r.frequency ? 'a month' : r.frequency.toLowerCase())}</span></td>
        <td class="amt">${v.monthsLeft === null ? '—' : v.monthsLeft}<span class="sub">${total ? `of ${total} left` : 'months left'}</span></td><td class="amt">${r.end_date ? fdate(r.end_date) : '—'}<span class="sub">ends</span></td></tr>`;
    }).join('');
    const emiTotal = emis.filter((x) => x.v.monthly).reduce((a, x) => a + x.v.monthly, 0) + loans.reduce((a, l) => a + (s.balances[l.id] > 0 ? C.num(l.min_payment) : 0), 0);
    const cardOwed = cards.reduce((a, c) => a + Math.max(0, s.balances[c.id]), 0);
    return `${cards.length ? `<div class="section-title"><h2>Credit cards</h2><span class="muted">${money0(cardOwed)} owed${s.credit.totalLimit ? ` · ${pct(s.credit.overallUtilisation)} of limits used` : ''} · <a href="#/bills">All bills</a></span></div>
      <div class="cc-grid">${tiles}</div>` : ''}
      ${loanRows || emiRows ? `<section class="panel" style="margin-bottom:22px"><div class="panel-head"><h2>Loans & EMIs</h2><span class="muted">${money0(emiTotal)} a month · <a href="#/debt">Payoff plan</a></span></div>
        <div class="table-wrap"><table class="ledger"><tbody>${loanRows}${emiRows}</tbody></table></div></section>` : ''}`;
  }

  // =====================================================================
  // Overview
  // =====================================================================
  T.views.dashboard = function () {
    if (!live().length) return T.vDashboard();
    const s = C.summary(S.data, today());
    const hist = C.netWorthHistory(S.data, today(), 12);
    const prev = hist.length > 1 ? hist[hist.length - 2].net : null;
    const delta = prev === null ? null : s.netWorth - prev;
    const f = C.monthFlows(S.data.transactions, thisMonth());
    const up = C.upcoming(S.data, today(), 30);
    const ins = C.insights(S.data, today(), money0);
    const total = s.assets + s.obligations || 1;
    const haveW = (s.assets / total) * 100;
    const accts = live();
    const list = (rows) => `<details><summary>Breakdown</summary><ul class="mini">${rows.map(([a, b]) => `<li><span>${esc(a)}</span><span class="num">${money(b)}</span></li>`).join('') || '<li>Nothing yet</li>'}</ul></details>`;
    const liquidRows = accts.filter((a) => !['Credit', 'Loan'].includes(a.type)).map((a) => [a.name, s.balances[a.id]]).filter((r) => r[1]);
    const invRows = (S.data.investments || []).map((i) => [i.name, C.investmentValue(i, today())]);
    const obRows = [...accts.filter((a) => ['Credit', 'Loan'].includes(a.type)).map((a) => [a.name, s.balances[a.id]]).filter((r) => r[1]), ...s.people.filter((p) => p.net < 0).map((p) => [p.person + ' (owed)', -p.net])];
    const cats = Object.entries(f.byCategory).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const attn = T.attention ? T.attention() : [];
    const goals = S.data.goals || [];
    const groups = {};
    accts.filter((a) => a.type === 'Credit').forEach((a) => { const c = s.credit.cards[a.id]; const g = c.shared ? c.group : a.name; (groups[g] = groups[g] || { name: g, cards: [], ...c }).cards.push(a.name); });

    main(`<div class="page-head"><div><h1>${T.greeting()}, ${esc(T.firstName())}</h1><p>${fdate(today())} · here is where your money stands.</p></div><div class="row">${T.addTxBtn}</div></div>
      <section class="beam" aria-label="Balance sheet">${T.guilloche()}
        <div class="beam-top"><div><div class="beam-eyebrow">Net worth</div><div class="beam-net ${s.netWorth < 0 ? 'neg' : ''}" data-count="${s.netWorth}">${money0(s.netWorth)}</div>
          <div class="beam-sub">${delta !== null && Math.abs(delta) >= 1 ? `<span class="delta ${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '▲' : '▼'} ${money0(Math.abs(delta))}</span><span>since last month</span>` : '<span>What you have minus what you owe</span>'}</div></div>
          <div class="beam-side">${sparkline(hist.map((h) => h.net))}<span>Liquidity gap</span><b class="${s.liquidityGap < 0 ? 'neg' : 'pos'}">${money0(s.liquidityGap)}</b>Cash in hand minus everything owed now</div></div>
        <div class="beam-bar" role="img" aria-label="Assets ${money0(s.assets)} against obligations ${money0(s.obligations)}"><div class="have" style="width:${haveW}%"></div><div class="owe" style="width:${100 - haveW}%"></div></div>
        <div class="beam-legend"><span>You have <b class="pos">${money0(s.assets)}</b></span><span>You owe <b class="neg">${money0(s.obligations)}</b></span></div>
        <div class="figs">
          <div class="fig"><div class="fig-label">Liquid reserves</div><div class="fig-value">${money0(s.liquid)}</div><div class="fig-note">Bank, cash and wallets</div>${list(liquidRows)}</div>
          <div class="fig"><div class="fig-label">Invested</div><div class="fig-value">${money0(s.invested)}</div><div class="fig-note">Current value</div>${list(invRows)}</div>
          <div class="fig"><div class="fig-label">Owed to you</div><div class="fig-value">${money0(s.receivable)}</div><div class="fig-note">Money people owe you</div>${list(s.people.filter((p) => p.net > 0).map((p) => [p.person, p.net]))}</div>
          <div class="fig"><div class="fig-label">Total obligations</div><div class="fig-value neg">${money0(s.obligations)}</div><div class="fig-note">Cards ${money0(s.cardOutstanding)}${s.loans ? ` · loans ${money0(s.loans)}` : ''} · people ${money0(s.payable)}</div>${list(obRows)}</div>
          <div class="fig"><div class="fig-label">Monthly commitments</div><div class="fig-value">${money0(s.monthlyCommitments)}</div><div class="fig-note">Monthly EMIs and subscriptions</div></div>
        </div>
      </section>
      <div class="quick-actions">
        <button class="qa" data-qa="Expense"><span class="ico" style="background:rgba(255,107,122,.14)">↗</span><span>Add expense<small>Spent money</small></span></button>
        <button class="qa" data-qa="Income"><span class="ico" style="background:rgba(74,222,155,.14)">↙</span><span>Add income<small>Salary, refunds, interest</small></span></button>
        <button class="qa" data-qa="Transfer"><span class="ico" style="background:rgba(122,162,255,.14)">⇄</span><span>Transfer or pay a card<small>Between your accounts</small></span></button>
      </div>
      ${cardsAndLoans(s)}
      ${ins.length ? `<div class="section-title"><h2>Insights</h2><span class="muted">${ins.length} things Tally Up noticed</span></div>
      <div class="insights" tabindex="0" aria-label="Insights">${ins.map((i) => `<article class="insight ${i.tone}"><div class="i-title">${esc(i.title)}</div><div class="i-value">${i.isMoney ? money0(i.value) : esc(i.value)}</div><div class="i-body">${esc(i.body)}</div></article>`).join('')}</div>` : ''}
      <div class="grid-2" style="margin-bottom:20px">
        <section class="panel"><div class="panel-head"><h2>Spending pace</h2><span class="muted">${fmonth(thisMonth())} vs last month</span></div><div class="chart short"><canvas id="ch-pace" role="img" aria-label="Spending so far this month compared with last month"></canvas></div>
          <div class="lines" style="margin-top:8px">${cats.map(([c, v]) => `<div class="line"><div><span class="cat-ico" aria-hidden="true">${T.catIcon(c)}</span>${esc(c)}</div><div class="num" style="text-align:right;align-self:center">${money0(v)} <span class="muted">${f.expense ? pct(v / f.expense) : ''}</span></div></div>`).join('') || '<p class="muted">No spending yet this month.</p>'}</div></section>
        <section class="panel"><div class="panel-head"><h2>Cash flow</h2><a href="#/analytics">Full analysis</a></div><div class="chart short"><canvas id="ch-flow" role="img" aria-label="Income and spending for the last 6 months"></canvas></div>
          <table class="ledger" style="margin-top:8px"><tbody><tr><td>Income this month</td><td class="amt pos">${money(f.income)}</td></tr><tr><td>Spent <span class="sub">Expenses minus refunds</span></td><td class="amt">${money(f.expense)}</td></tr></tbody>
          <tfoot><tr><td>Saved</td><td class="amt ${f.saved < 0 ? 'neg' : 'pos'}">${money(f.saved)}</td></tr></tfoot></table></section>
      </div>
      <div class="grid-2" style="margin-bottom:20px">
        <section class="panel"><div class="panel-head"><h2>Needs attention</h2><span class="muted">${attn.length || ''}</span></div>${attn.length ? `<div class="attn-list">${attn.slice(0, 6).map((i) => `<a class="attn" href="${i.href}"><span class="dot ${i.level}"></span><span><span class="attn-t">${i.text}</span><span class="attn-s">${i.sub}</span></span></a>`).join('')}</div>` : '<p class="muted">All clear. Budgets, card limits and bills look fine.</p>'}</section>
        <section class="panel"><div class="panel-head"><h2>Due in the next 30 days</h2><span class="muted num">${money(up.reduce((a, b) => a + (b.amount || 0), 0))}</span></div>
          ${up.length ? `<table class="ledger"><tbody>${up.map((u) => `<tr><td><span class="cat-ico" aria-hidden="true">${u.kind === 'Card bill' ? '💳' : u.kind === 'EMI' ? '🏦' : '🔁'}</span>${esc(u.name)}<span class="sub" style="margin-left:40px">${esc(u.kind)}</span></td><td style="white-space:nowrap">${u.overdue ? '<span class="tag red">Overdue</span>' : fdate(u.date)}</td><td class="amt">${money(u.amount)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Nothing due. Add card bills and EMIs to see them here.</p>'}</section>
      </div>
      <div class="grid-2">
        <section class="panel"><div class="panel-head"><h2>Goals</h2><a href="#/goals">All goals</a></div>
          ${goals.length ? `<div class="lines">${goals.slice(0, 4).map((g) => { const P = C.goalProgress(g, S.data.investments, today()); return `<div class="line"><div>🎯 ${esc(g.name)}</div><div class="num" style="text-align:right">${money0(P.total)} <span class="muted">of ${money0(g.target)}</span></div>${meter(P.pct, 2, 2)}</div>`; }).join('')}</div>` : '<p class="muted" style="margin-top:0">No goals yet. <button class="link" data-add="goals">Add one</button></p>'}</section>
        <section class="panel"><div class="panel-head"><h2>People</h2><a href="#/people">Lent & borrowed</a></div>
          ${s.people.filter((p) => p.net !== 0).length ? `<table class="ledger"><tbody>${s.people.filter((p) => p.net !== 0).slice(0, 5).map((p) => `<tr><td>${esc(p.person)}<span class="sub">${p.net > 0 ? 'Owes you' : 'You owe'}</span></td><td class="amt">${T.signed(p.net)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted" style="margin-top:0">Nobody owes you, and you owe nobody.</p>'}</section>
      </div>`);

    countUp($('[data-count]'), s.netWorth, money0);
    $$('[data-paybill]').forEach((btn) => btn.addEventListener('click', (e) => { e.stopPropagation(); T.payBill(btn.dataset.paybill); }));
    $$('[data-cc]').forEach((el) => el.addEventListener('click', (e) => { if (e.target.closest('button')) return; e.stopPropagation(); location.hash = '#/transactions?account=' + el.dataset.cc; }));
    $$('[data-qa]').forEach((b) => b.addEventListener('click', () => T.quickAdd(b.dataset.qa)));
    // spending pace: cumulative spend by day, this month vs last month
    const now = new Date(), y = now.getFullYear(), m = now.getMonth();
    const days = new Date(y, m + 1, 0).getDate();
    const cum = (yy, mm, upto) => { const d = C.dailySpend(S.data.transactions, C.iso(new Date(yy, mm, 1)), C.iso(new Date(yy, mm + 1, 0))); let run = 0; const out = []; for (let i = 1; i <= days; i++) { if (i > upto) { out.push(null); continue; } run += d[C.iso(new Date(yy, mm, i))] || 0; out.push(C.r2(run)); } return out; };
    chart('ch-pace', { type: 'line', data: { labels: Array.from({ length: days }, (_, i) => i + 1), datasets: [
      { label: 'This month', data: cum(y, m, now.getDate()), borderColor: '#E3B55B', backgroundColor: 'rgba(227,181,91,.12)', fill: true, tension: 0.3, pointRadius: 0, borderWidth: 2.5 },
      { label: 'Last month', data: cum(y, m - 1, days), borderColor: 'rgba(255,255,255,.35)', borderDash: [4, 4], tension: 0.3, pointRadius: 0, borderWidth: 1.5 }] },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10 } }, tooltip: tipMoney }, scales: { y: { ticks: { callback: rupeeTick } }, x: { grid: { display: false }, ticks: { maxTicksLimit: 8 } } } } });
    const tr = C.trend(S.data.transactions, thisMonth(), 6);
    chart('ch-flow', { type: 'bar', data: { labels: tr.map((t) => MONTHS[+t.month.slice(5) - 1]), datasets: [
      { label: 'Income', data: tr.map((t) => t.income), backgroundColor: '#4ADE9B', borderRadius: 6, maxBarThickness: 18 },
      { label: 'Spent', data: tr.map((t) => t.expense), backgroundColor: '#E3B55B', borderRadius: 6, maxBarThickness: 18 }] },
      options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10 } }, tooltip: tipMoney }, scales: { y: { ticks: { callback: rupeeTick } }, x: { grid: { display: false } } } } });
  };
  delete T.after.dashboard; // the new Overview includes "Needs attention" and goals itself

  // =====================================================================
  // Quick add
  // =====================================================================
  const usage = (type, field) => {
    const m = {};
    const from = C.iso(new Date(Date.now() - 120 * 86400000));
    for (const t of S.data.transactions || []) if (t.type === type && t.date >= from && t[field]) m[t[field]] = (m[t[field]] || 0) + 1;
    return Object.entries(m).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  };
  T.quickAdd = function (type) {
    if (T.bookRole() === 'viewer') return toast('You can view this book but not change it.', true);
    const d = $('#dlg');
    const st = { type: ['Expense', 'Income', 'Transfer'].includes(type) ? type : 'Expense', amount: '', category: null, from: null, to: null, description: '', date: today(), tags: null };
    const catsFor = (t) => {
      const kind = t === 'Income' ? 'income' : 'expense';
      const all = catOpts(kind).map((c) => c[0]);
      const used = usage(t, 'category').filter((c) => all.includes(c));
      return [...new Set([...used, ...all])];
    };
    const acctsFor = (field) => {
      const all = live().map((a) => a.id);
      const used = usage(st.type, field === 'to' ? 'to_account_id' : 'from_account_id').filter((id) => all.includes(id));
      return [...new Set([...used, ...all])];
    };
    let drawing = false;
    const draw = () => { if (drawing) return; drawing = true; try { drawInner(); } finally { drawing = false; } };
    const drawInner = () => {
      const cats = catsFor(st.type);
      const showCats = cats.slice(0, 9);
      if (st.category && !showCats.includes(st.category)) showCats.push(st.category);
      const accChips = (field, label) => {
        const all = acctsFor(field), shown = all.slice(0, 7);
        if (st[field] && !shown.includes(st[field])) shown.push(st[field]);
        const rest = all.filter((id) => !shown.includes(id));
        return `<div class="qa-label">${label}</div><div class="chips">${shown.map((id) => `<button type="button" class="chip ${st[field] === id ? 'on' : ''}" data-acc="${field}:${id}">${esc(acctName(id))}</button>`).join('')}
          ${rest.length ? `<select data-moreacc="${field}" aria-label="More accounts" style="padding:7px 10px;border-radius:12px"><option value="">More…</option>${rest.map((id) => `<option value="${esc(id)}">${esc(acctName(id))}</option>`).join('')}</select>` : ''}</div>`;
      };
      const yest = C.iso(new Date(Date.now() - 86400000));
      d.className = 'qa-sheet';
      d.innerHTML = `<form method="dialog" novalidate><div class="modal-head"><h2>Quick add</h2><button type="button" class="x" aria-label="Close" data-close>×</button></div>
        <div class="modal-body">
          <div class="seg" role="tablist">${['Expense', 'Income', 'Transfer'].map((t) => `<button type="button" class="${st.type === t ? 'on' : ''}" data-t="${t}" role="tab" aria-selected="${st.type === t}">${t}</button>`).join('')}</div>
          <div class="qa-amount"><span>${esc(T.base() === 'INR' ? '₹' : T.base())}</span><input type="number" inputmode="decimal" step="any" min="0" placeholder="0" value="${esc(st.amount)}" data-amt aria-label="Amount"></div>
          <input data-desc placeholder="${st.type === 'Income' ? 'From where? e.g. Salary' : st.type === 'Transfer' ? 'What for? e.g. Card bill' : 'Where? e.g. Swiggy, rent'}" value="${esc(st.description)}" list="qa-desc" style="width:100%;margin:6px 0 14px" aria-label="Description">
          <datalist id="qa-desc">${[...new Set((S.data.transactions || []).filter((t) => t.type === st.type).map((t) => t.description).filter(Boolean))].slice(0, 200).map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
          ${st.type !== 'Transfer' ? `<div class="qa-label">Category</div><div class="chips">${showCats.map((c) => `<button type="button" class="chip ${st.category === c ? 'on' : ''}" data-cat="${esc(c)}"><span aria-hidden="true">${T.catIcon(c)}</span>${esc(c)}</button>`).join('')}
            ${cats.length > showCats.length ? `<select data-morecat aria-label="More categories" style="padding:7px 10px;border-radius:12px"><option value="">More…</option>${cats.filter((c) => !showCats.includes(c)).map((c) => `<option>${esc(c)}</option>`).join('')}</select>` : ''}</div>` : ''}
          ${st.type === 'Expense' ? accChips('from', 'Paid from') : st.type === 'Income' ? accChips('to', 'Received in') : accChips('from', 'From') + accChips('to', 'To')}
          <div class="qa-label">When</div><div class="chips"><button type="button" class="chip ${st.date === today() ? 'on' : ''}" data-date="${today()}">Today</button><button type="button" class="chip ${st.date === yest ? 'on' : ''}" data-date="${yest}">Yesterday</button>
            <input type="date" value="${st.date}" data-date-in aria-label="Date" style="padding:7px 10px;border-radius:12px"></div>
          <p class="hint err-line neg" aria-live="polite"></p></div>
        <div class="modal-foot"><button type="button" class="link" data-more title="Split, receipt, tags, tax and currency">More options</button>
          <div class="row"><button type="button" class="btn ghost" data-save-next>Save & add another</button><button class="btn" type="submit">Save</button></div></div></form>`;
      const amt = $('[data-amt]', d);
      const fit = () => { amt.style.width = Math.max(2, String(amt.value || '0').length + 0.6) + 'ch'; };
      fit();
      amt.addEventListener('input', () => { st.amount = amt.value; fit(); });
      const desc = $('[data-desc]', d);
      desc.addEventListener('input', () => (st.description = desc.value));
      desc.addEventListener('change', () => {
        if (drawing || !desc.isConnected) return;
        st.description = desc.value;
        const hit = C.applyRules(S.data.rules, { description: st.description });
        const prev = (S.data.transactions || []).find((t) => t.type === st.type && t.description === st.description);
        if (hit && hit.category && !st.category) st.category = hit.category;
        else if (prev && !st.category) st.category = prev.category;
        if (hit && hit.tags) st.tags = hit.tags;
        if (prev && st.type === 'Expense' && !st.from) st.from = prev.from_account_id;
        draw(); $('[data-desc]', d).focus();
      });
      $$('[data-t]', d).forEach((b) => b.addEventListener('click', () => { st.type = b.dataset.t; st.category = null; draw(); $('[data-amt]', d).focus(); }));
      $$('[data-cat]', d).forEach((b) => b.addEventListener('click', () => { st.category = st.category === b.dataset.cat ? null : b.dataset.cat; draw(); }));
      const mc = $('[data-morecat]', d); if (mc) mc.addEventListener('change', () => { st.category = mc.value || null; draw(); });
      $$('[data-acc]', d).forEach((b) => b.addEventListener('click', () => { const [f, id] = b.dataset.acc.split(':'); st[f] = st[f] === id ? null : id; draw(); }));
      $$('[data-moreacc]', d).forEach((sel) => sel.addEventListener('change', () => { if (sel.value) { st[sel.dataset.moreacc] = sel.value; draw(); } }));
      $$('[data-date]', d).forEach((b) => b.addEventListener('click', () => { st.date = b.dataset.date; draw(); }));
      $('[data-date-in]', d).addEventListener('change', (e) => { st.date = e.target.value || today(); draw(); });
      $$('[data-close]', d).forEach((b) => b.addEventListener('click', () => d.close()));
      $('[data-more]', d).addEventListener('click', () => { d.className = ''; openForm('transactions', toRow()); });
      $('form', d).addEventListener('submit', (e) => { e.preventDefault(); save(false); });
      $('[data-save-next]', d).addEventListener('click', () => save(true));
    };
    const toRow = () => {
      const isTransfer = st.type === 'Transfer';
      const toCredit = isTransfer && st.to && (live().find((a) => a.id === st.to) || {}).type === 'Credit';
      return { date: st.date, type: toCredit ? 'Card Bill Payment' : st.type, description: st.description || null, amount: num(st.amount) || null,
        category: isTransfer ? 'Transfer / Payment' : st.category, from_account_id: st.type === 'Income' ? null : st.from, to_account_id: st.type === 'Expense' ? null : st.to, tags: st.tags };
    };
    const save = async (again) => {
      const err = (m) => { $('.err-line', d).textContent = m; };
      const r = toRow();
      if (!(r.amount > 0)) { $('[data-amt]', d).focus(); return err('Enter an amount.'); }
      if (st.type === 'Expense' && !st.from) return err('Choose the account you paid from.');
      if (st.type === 'Income' && !st.to) return err('Choose the account it came into.');
      if (st.type === 'Transfer' && (!st.from || !st.to)) return err('Choose both accounts.');
      if (st.type === 'Transfer' && st.from === st.to) return err('Choose two different accounts.');
      if (!r.description) r.description = st.type === 'Transfer' ? `${acctName(st.from)} → ${acctName(st.to)}` : r.category || st.type;
      try {
        const bad = C.overdrafts(S.data.accounts, S.data.transactions, [r], []);
        if (bad.length) return err(T.overdraftMsg(bad[0]));
        await store.insert('transactions', r);
        toast(`Saved ${money(r.amount)}${r.category && st.type !== 'Transfer' ? ' · ' + r.category : ''}`);
        S.data = await store.loadAll();
        if (again) { Object.assign(st, { amount: '', description: '', tags: null, category: null }); draw(); $('[data-amt]', d).focus(); }
        else { d.close(); d.className = ''; render(); }
      } catch (e) { err(e.message); }
    };
    draw();
    d.addEventListener('close', () => { d.className = ''; }, { once: true });
    if (!d.open) d.showModal();
    $('[data-amt]', d).focus();
  };
})();
