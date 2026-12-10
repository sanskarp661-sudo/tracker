/* Made-up sample data for demo mode. Dates are relative to today so it always looks current. */
window.SAMPLE_DATA = function () {
  const d = (monthsAgo, day) => { const t = new Date(); const x = new Date(t.getFullYear(), t.getMonth() - monthsAgo, Math.min(day, 28)); return x.toISOString().slice(0, 10); };
  const id = (() => { let n = 0; return () => 'smp-' + ++n; })();
  const A = {
    sbi: { id: id(), name: 'SBI savings', type: 'Bank', opening_balance: 42000, sort: 0 },
    kotak: { id: id(), name: 'Kotak salary account', type: 'Bank', opening_balance: 18500, sort: 1 },
    cash: { id: id(), name: 'Cash', type: 'Cash', opening_balance: 3200, sort: 2 },
    paytm: { id: id(), name: 'Paytm wallet', type: 'Wallet', opening_balance: 650, sort: 3 },
    hdfc: { id: id(), name: 'HDFC Millennia card', type: 'Credit', opening_balance: 4200, credit_limit: 90000, statement_day: 12, due_day: 2, sort: 4 },
    icici1: { id: id(), name: 'ICICI Amazon Pay card', type: 'Credit', opening_balance: 0, credit_limit: 60000, limit_group: 'ICICI shared limit', statement_day: 18, due_day: 5, sort: 5 },
    icici2: { id: id(), name: 'ICICI Coral RuPay card', type: 'Credit', opening_balance: 0, credit_limit: 60000, limit_group: 'ICICI shared limit', statement_day: 18, due_day: 5, sort: 6 },
  };
  const tx = [];
  const add = (m, day, description, type, category, from, to, amount) => tx.push({ id: id(), date: d(m, day), description, type, category, from_account_id: from ? from.id : null, to_account_id: to ? to.id : null, amount, notes: null });
  const spends = [['Swiggy', 'Food & Dining', 'hdfc', 640], ['Big Basket', 'Groceries', 'icici1', 2350], ['Indian Oil', 'Fuel & Transport', 'icici2', 1800], ['Uber', 'Fuel & Transport', 'paytm', 280],
    ['Amazon', 'Shopping', 'icici1', 1899], ['Electricity bill', 'Bills & Utilities', 'sbi', 1460], ['Airtel postpaid', 'Bills & Utilities', 'hdfc', 599], ['Zomato', 'Food & Dining', 'hdfc', 520],
    ['Apollo Pharmacy', 'Health', 'cash', 430], ['PVR', 'Entertainment', 'hdfc', 760], ['DMart', 'Groceries', 'cash', 1640], ['Myntra', 'Shopping', 'icici1', 2199]];
  for (let m = 5; m >= 0; m--) {
    add(m, 1, 'Salary', 'Income', 'Salary', null, A.kotak, 78000);
    add(m, 2, 'House rent', 'Expense', 'Rent', A.kotak, null, 18000);
    add(m, 3, 'Move to savings', 'Transfer', 'Transfer / Payment', A.kotak, A.sbi, 25000);
    add(m, 5, 'HDFC card bill', 'Card Bill Payment', 'Transfer / Payment', A.sbi, A.hdfc, 6000 + m * 300);
    add(m, 6, 'ICICI card bill', 'Card Bill Payment', 'Transfer / Payment', A.sbi, A.icici1, 5200 + m * 250);
    add(m, 10, 'Nifty 50 index fund SIP', 'Investment', 'Investment', A.sbi, null, 5000);
    spends.forEach(([desc, cat, acc, amt], i) => { if ((i + m) % 5 !== 4) add(m, 4 + i * 2, desc, 'Expense', cat, A[acc], null, Math.round(amt * (0.8 + ((i * 7 + m * 3) % 9) / 20))); });
    if (m % 2 === 0) add(m, 20, 'Cashback', 'Income', 'Cashback & Rewards', null, A.hdfc, 180);
  }
  add(0, 14, 'Amazon return', 'Refund', 'Shopping', null, A.icici1, 899);
  return {
    accounts: Object.values(A).map((a) => ({ statement_day: null, due_day: null, credit_limit: null, limit_group: null, archived: false, ...a })),
    transactions: tx,
    card_bills: [
      { id: id(), account_id: A.hdfc.id, statement_month: d(1, 1), statement_amount: 6300, minimum_due: 320, due_date: d(0, 2), paid_amount: 6300, notes: null },
      { id: id(), account_id: A.icici1.id, statement_month: d(0, 1), statement_amount: 8420, minimum_due: 430, due_date: d(-1, 5), paid_amount: 0, notes: null },
    ],
    recurring: [
      { id: id(), name: 'Phone EMI', kind: 'EMI', account_id: A.hdfc.id, amount: 2499, frequency: 'Monthly', debit_day: 15, start_date: d(4, 15), end_date: d(-8, 15), active: true, notes: 'No-cost EMI, 12 months' },
      { id: id(), name: 'Netflix', kind: 'Subscription', account_id: A.hdfc.id, amount: 199, frequency: 'Monthly', debit_day: 8, start_date: null, end_date: null, active: true, notes: null },
      { id: id(), name: 'Google One', kind: 'Subscription', account_id: A.icici1.id, amount: 1950, frequency: 'Yearly', debit_day: 22, start_date: d(9, 22), end_date: null, active: true, notes: null },
    ],
    investments: [
      { id: id(), name: 'SBI fixed deposit', type: 'Fixed Deposit', platform: 'SBI', invested: 50000, current_value: null, interest_rate: 0.07, monthly_sip: null, start_date: d(8, 10), maturity_date: d(-16, 10), notes: null },
      { id: id(), name: 'Nifty 50 index fund', type: 'Mutual Fund', platform: 'Groww', invested: 30000, current_value: 32640, interest_rate: null, monthly_sip: 5000, start_date: d(6, 10), maturity_date: null, notes: null },
    ],
    ledger: [
      { id: id(), date: d(2, 9), person: 'Rohit', direction: 'Lent', amount: 8000, returned: 3000, due_date: d(-1, 1), notes: 'Trip advance' },
      { id: id(), date: d(1, 15), person: 'Meera', direction: 'Borrowed', amount: 5000, returned: 0, due_date: null, notes: null },
      { id: id(), date: d(0, 3), person: 'Rohit', direction: 'Borrowed', amount: 1200, returned: 0, due_date: null, notes: 'Dinner split' },
    ],
    budgets: [['Food & Dining', 3000], ['Groceries', 5000], ['Fuel & Transport', 3000], ['Shopping', 4000], ['Bills & Utilities', 2500], ['Rent', 18000], ['Health', 1500], ['Entertainment', 1500]]
      .map(([category, monthly_limit]) => ({ id: id(), category, monthly_limit })),
  };
};
