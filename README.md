# TallyUp: personal finance website

Anyone can sign up and track their bank accounts, credit cards (including shared limits), card bills, EMIs and subscriptions, investments (FD value worked out daily), money lent and borrowed, and monthly budgets. An analysis page covers trends, categories, top merchants, card usage and net worth. Each user sees only their own data.

The calculations match the Google Sheet trackers. `tests/calc.test.js` checks them against the real figures (run `node tests/calc.test.js`).

## What's in the folder

| Path | What it is |
|---|---|
| `index.html` | The website (one page; no build step) |
| `assets/app.js` | All screens and forms |
| `assets/calc.js` | The money maths (balances, shared limits, FD interest, netting, bill status) |
| `assets/store.js` | Saves data to Supabase, or to the browser in demo mode |
| `assets/config.js` | Site settings (name, and where data is saved) |
| `api/index.php` | The PHP backend: sign-up, sign-in and data |
| `api/config.sample.php` | Template for `api/config.php` (your database password; never commit it) |
| `mysql/schema.sql` | Creates the MySQL tables on Hostinger |
| `assets/sample.js` | Made-up data for the demo-mode "Load sample data" button |
| `supabase/schema.sql` | Creates the database tables and the security rules |
| `supabase/import-sanskar.sql` | Loads Sanskar's sheet data into his account |
| `supabase/import-khushi.sql` | Loads Khushi's sheet data into her account |

## Going live on Hostinger (PHP + MySQL)

The site saves data through a small PHP backend (`api/index.php`) into your Hostinger MySQL database. Each user can only read and change their own rows.

1. **Create the tables:** go to hPanel → Databases → **phpMyAdmin**, open your database, click the **SQL** tab, paste all of `mysql/schema.sql`, and click **Go**.
2. **Connect the backend:** in hPanel → **File Manager**, open the site folder, then `api/`.
   - Copy `config.sample.php` to a new file named **`config.php`**.
   - Fill in your database name, user and password. You can find them in hPanel → Databases → MySQL Databases.
   - `config.php` is in `.gitignore`, so the password never goes to GitHub, and Git deploys leave it in place.
3. **Password reset emails:** create the mailbox from `mail_from` (for example `no-reply@sanskar.pro`) in hPanel → Emails. This helps the reset emails get delivered.
4. **Turn on SSL** for the subdomain in hPanel → Security → SSL.

Once `config.php` is in place, the yellow "Demo mode" note disappears and accounts are real.

### Bringing in the existing sheet data
1. Each person signs up on the site with the email used in their import file.
2. In phpMyAdmin → SQL, run `mysql/import-sanskar.sql`, then `mysql/import-khushi.sql`. In the Khushi file, put her email in place of `KHUSHI_EMAIL_HERE` first.
3. The import files hold personal financial data. They are kept out of this public repo; they are in the private zip.

### Alternative: Supabase
`supabase/schema.sql` and the Supabase settings in `assets/config.js` still work. To use them, set `API_URL` to `''` and fill in `SUPABASE_URL` and `SUPABASE_ANON_KEY`.


## Features
- **Overview:** net worth with a 12-month trend; smart insights (spending pace, month-end forecast, unusual spends, emergency cushion, yearly subscription cost and more); spending-pace and cash-flow charts. Quick add (press N, or the + button) for fast entries.
- **Accounts:** bank accounts, credit cards (with shared limits), loans, cash and wallets. Every balance is worked out from its transactions.
- **Transactions:**
  - Tags, splits across several categories, receipt photos or PDFs, and foreign currency at live exchange rates.
  - Tax tags, such as 80C or 80D.
  - Imports from bank SMS (UPI and card alerts) and from CSV or OFX statements, with a preview that flags possible duplicates.
  - Auto-categorise rules.
- **Recurring payments:** card bills; EMIs and subscriptions with optional automatic entries; renewal reminders and price-change alerts.
- **Budgets:** three ways to budget:
  - Category limits, with rollover.
  - Zero-based budgeting.
  - 50/30/20.

  Alerts show at 75%, 90% and 100% of a budget.
- **Debt:** snowball vs avalanche payoff planner; card-limit use (flagged above 30%); loan schedule with prepayment savings; EMI calculator.
- **Goals:** savings goals, with the monthly amount needed to reach each one. Link FDs, mutual funds, gold or jewellery, and their current value counts towards the goal.
- **Investments:** current value (FD interest worked out automatically), asset allocation, CAGR and portfolio XIRR.
- **Lent & borrowed:** netted per person, plus "split a bill".
- **Analysis:**
  - Income vs spending trend and category breakdowns.
  - Top places you spent.
  - Net worth timeline.
  - Cash-flow (Sankey) diagram and spending heatmap.
- **Planning:** FIRE calculator; tax deduction report for the financial year, with CSV export.
- **Sharing and security:**
  - Shared household books, view-only or editor.
  - Privacy mode that blurs amounts.
  - App lock with a PIN, plus fingerprint or face where the device supports it.
  - Email alerts.
  - Encrypted daily backups.
  - Excel, CSV and JSON exports.

## Daily job (email alerts, automatic EMI entries, backups)
In hPanel, go to Advanced → Cron Jobs and add a PHP job that runs once a day. Use the command shown in TallyUp → Settings → Alerts. It looks like this:
`/usr/bin/php /home/<user>/domains/sanskar.pro/public_html/tallyup/api/cron.php`

Database changes for new features are applied automatically the next time the site is opened.

## Demo mode
If neither `API_URL` nor `SUPABASE_URL` is set, the site runs in demo mode. Data stays in that browser only, and "Load sample data" fills it with made-up entries. This mode is for trying the site out, not for real users.

## How the numbers work (same as the sheets)
- **Card balance** = amount owed at start + spends − payments and refunds. Bank, cash and wallet balances work the other way round.
- **Shared limits:** cards with the same "Shared limit name" share one limit. That limit is counted once in totals.
- **FD value:** interest compounds every quarter, plus simple interest for the days since the last full quarter. It stops at maturity.
- **Lent and borrowed** are netted for each person.
- **Card bill status:** Paid, Overdue, Minimum paid, Due, or "Add statement" when no amount has been entered yet.
- **Monthly commitments** count only items charged monthly. Quarterly and yearly charges are not split into months.
- **Spent** = expenses − refunds.
- **EMIs:** log only the interest, GST and fees as expenses. The principal is already in the card balance or loan.

## Making changes later
End users can only enter data through the website. Changes to logic and design are made in these files (for example with Claude), then the folder is published again.
