const C = require('../assets/calc.js');
let fails = 0;
const ok = (name, cond, got) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' got: ' + JSON.stringify(got))); if (!cond) fails++; };
const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;

// splits
const tx = [
  { date: '2026-12-02', type: 'Expense', category: 'Groceries', amount: 1000, splits: [{ category: 'Groceries', amount: 700 }, { category: 'Shopping', amount: 300 }] },
  { date: '2026-12-03', type: 'Expense', category: 'Food & Dining', amount: 500, splits: '[{"category":"Health","amount":200}]' },
  { date: '2026-12-04', type: 'Income', category: 'Salary', amount: 50000 },
  { date: '2026-11-10', type: 'Expense', category: 'Groceries', amount: 400 },
];
const f = C.monthFlows(tx, '2026-12');
ok('split groceries 700', near(f.byCategory.Groceries, 700), f.byCategory);
ok('split shopping 300', near(f.byCategory.Shopping, 300), f.byCategory);
ok('split remainder to main category', near(f.byCategory['Food & Dining'], 300) && near(f.byCategory.Health, 200), f.byCategory);
ok('total spend unchanged', near(f.expense, 1500), f.expense);

// rollover: Nov limit 1000, spent 400 -> carry 600 into Dec
const bv = C.budgetViewRollover([{ category: 'Groceries', monthly_limit: 1000, rollover: true }, { category: 'Shopping', monthly_limit: 200, rollover: false }], tx, '2026-12');
ok('rollover carry 600', near(bv[0].carry, 600) && near(bv[0].available, 1600), bv[0]);
ok('no rollover', near(bv[1].carry, 0) && near(bv[1].remaining, -100), bv[1]);

// 50/30/20
const r = C.rule503020(tx, [], '2026-12');
ok('50/30/20 needs/wants', near(r.needs, 900) && near(r.wants, 600) && near(r.savings, 48500), r);

// debt payoff: avalanche never pays more interest than snowball
const debts = [{ name: 'Card A', balance: 50000, rate: 0.42, min: 2500 }, { name: 'Loan B', balance: 20000, rate: 0.14, min: 1000 }];
const sb = C.payoffPlan(debts, 5000, 'snowball'), av = C.payoffPlan(debts, 5000, 'avalanche');
ok('payoff finishes', sb.months > 0 && av.months > 0, [sb.months, av.months]);
ok('avalanche interest <= snowball', av.interest <= sb.interest + 0.01, [av.interest, sb.interest]);
ok('snowball pays smallest first', sb.order[0] === 'Loan B', sb.order);
ok('avalanche pays highest rate first', av.order[0] === 'Card A', av.order);
ok('stuck when payment too small', C.payoffPlan([{ name: 'X', balance: 100000, rate: 0.48, min: 100 }], 0, 'snowball').stuck === true);

// amortization: 10 lakh, 9%, 20 years -> EMI 8997.26
const emi = C.emiFor(1000000, 0.09, 240);
ok('EMI formula', near(emi, 8997.26, 0.02), emi);
const am = C.amortize(1000000, 0.09, emi, 0, 0);
ok('amortize 240 months', am.months === 240, am.months);
ok('amortize interest ~11.59L', near(am.interest, 1159343, 50), am.interest);
const am2 = C.amortize(1000000, 0.09, emi, 100000, 2000);
ok('prepayment saves months and interest', am2.months < 240 && am2.interest < am.interest, [am2.months, am2.interest]);

// CAGR / XIRR
ok('CAGR doubling in ~7.27y at 10%', near(C.cagr(100, 200, '2019-01-01', '2026-04-08'), 0.1, 0.002), C.cagr(100, 200, '2019-01-01', '2026-04-08'));
const x = C.xirr([{ date: '2025-01-01', amount: -10000 }, { date: '2026-01-01', amount: 11000 }]);
ok('XIRR 10%', near(x, 0.1, 0.002), x);

// FIRE
const fi = C.fire({ corpus: 0, monthlySaving: 50000, annualExpenses: 600000, returnRate: 0.1, inflation: 0.06, swr: 0.04 });
ok('FIRE target 1.5 Cr today', near(fi.target, 15000000), fi.target);
ok('FIRE years sensible', fi.years > 10 && fi.years < 40, fi.years);

// rules
ok('rule matches swiggy', (C.applyRules([{ match_text: 'swiggy, zomato', category: 'Food & Dining' }], { description: 'SWIGGY BANGALORE' }) || {}).category === 'Food & Dining');
ok('rule no match', C.applyRules([{ match_text: 'uber', category: 'Fuel & Transport' }], { description: 'Amazon' }) === null);

// SMS parsing
const m1 = C.parseBankMessage('Rs.450.00 debited from A/c XX1234 on 05-12-26 to VPA swiggy@icici UPI Ref 123456. Not you? Call 1800');
ok('UPI debit amount', m1 && m1.amount === 450 && m1.type === 'Expense', m1);
ok('UPI debit date', m1 && m1.date === '2026-12-05', m1 && m1.date);
ok('UPI last4', m1 && m1.last4 === '1234', m1 && m1.last4);
ok('UPI merchant', m1 && /swiggy/i.test(m1.description), m1 && m1.description);
const m2 = C.parseBankMessage('INR 2,499.00 spent on HDFC Bank Card x5678 at AMAZON PAY on 2026-12-08:10:11. Avl Lmt INR 45,000');
ok('card spend', m2 && m2.amount === 2499 && m2.last4 === '5678' && /amazon/i.test(m2.description) && m2.date === '2026-12-08', m2);
const m3 = C.parseBankMessage('Dear Customer, your A/c XX9012 is credited with INR 52,000.00 on 01-Dec-26 by NEFT from ACME CORP. Avl Bal INR 60,120');
ok('salary credit', m3 && m3.type === 'Income' && m3.amount === 52000 && m3.date === '2026-12-01', m3);
ok('OTP ignored', C.parseBankMessage('Your OTP for txn of Rs 500 is 123456') === null);
ok('multi message split', C.parseBankMessages('Rs 100 debited from A/c XX1111 to VPA a@b.\n\nRs 200 debited from A/c XX1111 to VPA c@d.').length === 2);

// OFX
const ofx = C.parseOFX('<OFX><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261205120000<TRNAMT>-450.50<NAME>SWIGGY</STMTTRN><STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261201<TRNAMT>52000<NAME>SALARY</STMTTRN></OFX>');
ok('OFX parse', ofx.length === 2 && ofx[0].amount === 450.5 && ofx[0].type === 'Expense' && ofx[1].type === 'Income' && ofx[0].date === '2026-12-05', ofx);

// tax
const ts = C.taxSummary({ transactions: [{ date: '2026-05-01', tax_section: '80C', amount: 100000, description: 'PPF' }, { date: '2027-02-01', tax_section: '80C', amount: 80000, description: 'ELSS' }, { date: '2026-03-01', tax_section: '80C', amount: 5000 }], investments: [] }, 2026);
ok('tax FY total and cap', ts.sections[0].total === 180000 && ts.sections[0].claimable === 150000 && ts.items.length === 2, ts);

// loans count as obligations
const sum = C.summary({ accounts: [{ id: 'b', type: 'Bank', opening_balance: 1000 }, { id: 'l', type: 'Loan', opening_balance: 50000 }], transactions: [{ type: 'Transfer', from_account_id: 'b', to_account_id: 'l', amount: 500, date: '2026-12-01' }] }, '2026-12-10');
ok('loan outstanding reduced by payment', sum.loans === 49500 && sum.obligations === 49500, [sum.loans, sum.obligations]);

console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
process.exit(fails ? 1 : 0);
