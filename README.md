# TallyUp: personal finance website

Anyone can sign up and track their bank accounts, credit cards (including shared limits), card bills, EMIs and subscriptions, investments (FD value worked out daily), money lent and borrowed, and monthly budgets. An analysis page covers trends, categories, top merchants, card usage and net worth. Each user sees only their own data.

The calculations match the Google Sheet trackers they replace.

## What's in the folder

| Path | What it is |
|---|---|
| `index.html` | The website (one page; no build step) |
| `assets/app.js` | All screens and forms |
| `assets/calc.js` | The money maths (balances, shared limits, FD interest, netting, bill status) |
| `assets/store.js` | Saves data to Supabase, or to the browser in demo mode |
| `assets/config.js` | **Your settings: fill in the Supabase keys here** |
| `assets/sample.js` | Made-up data for the demo-mode "Load sample data" button |
| `supabase/schema.sql` | Creates the database tables and the security rules |

## Going live (about 15 minutes, free tiers)

### 1. Create the database (Supabase)
1. Sign up at supabase.com and create a new project (region: Mumbai). Save the database password somewhere safe.
2. Open **SQL Editor → New query**, paste all of `supabase/schema.sql`, and press **Run**.
3. Open **Project Settings → API**. Copy the **Project URL** and the **anon public** key.
4. In **Authentication → URL Configuration**, set **Site URL** to your website address (from step 2 below). Add the same address under **Redirect URLs**.
5. Optional: **Authentication → Providers → Google** to allow "Continue with Google". Then set `GOOGLE_SIGN_IN: true` in `config.js`.
6. Optional: **Authentication → Providers → Email**. Leave "Confirm email" on so new users verify their address.

### 2. Put the keys in and publish
1. Open `assets/config.js` and paste the URL and anon key. The anon key is meant to be public; the security rules in the database keep each user's data private.
2. Publish the folder:
   - **Netlify:** go to app.netlify.com/drop and drag the whole folder in. Or
   - **Vercel:** create a new project and upload the folder (framework: Other, no build command).
3. To use your own domain (for example `finance.mosaicengine.in`), add it in Netlify or Vercel, then point a CNAME record at it from your domain's DNS.

### 3. Bring in the existing sheet data
The import files hold personal financial data, so they are kept out of this public repo (see `.gitignore`). They are in the private zip.

1. Each person signs up on the live site with the email used in their import file.
2. In `supabase/import-khushi.sql`, replace `KHUSHI_EMAIL_HERE` (it appears twice) with the email Khushi used.
3. In Supabase **SQL Editor**, run `import-sanskar.sql`, then `import-khushi.sql`. Running a file twice does no harm.
4. Sign in and check the Overview. The figures should match the sheets.

## Demo mode
If `SUPABASE_URL` is empty, the site runs in demo mode. Data stays in that browser only, and "Load sample data" fills it with made-up entries. This mode is for trying the site out, not for real users.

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
