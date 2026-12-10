<?php
/*
 * Tally Up daily job. Run it once a day from hPanel → Advanced → Cron Jobs (PHP):
 *   /usr/bin/php /home/<you>/domains/.../api/cron.php
 * It: adds automatic EMI/subscription entries, emails each user a short digest
 * (bills due soon, budgets at 75/90/100%, renewals and price changes), and keeps 14 days of encrypted backups.
 */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require __DIR__ . '/lib.php';
$CFG = require __DIR__ . '/config.php';
[$db, $err] = tu_connect($CFG);
if (!$db) { fwrite(STDERR, "Database connection failed\n"); exit(1); }
migrate($db);

$today = today();
$soon = date('Y-m-d', strtotime('+3 days'));
$month = date('Y-m');
$fmt = fn($x) => '₹' . number_format((float)$x, 2);

foreach ($db->query('SELECT * FROM users')->fetchAll() as $u) {
    $uid = $u['id'];
    $added = autoLog($db, $uid);
    try { writeBackup($db, $CFG, $uid); } catch (Throwable $e) { /* keep going */ }
    if (!(int)($u['alerts_email'] ?? 1) || ($u['last_alert_date'] ?? null) === $today) continue;

    $lines = [];
    // card bills due in the next 3 days (or overdue)
    $q = $db->prepare('SELECT b.*, a.name FROM card_bills b LEFT JOIN accounts a ON a.id = b.account_id WHERE b.user_id = ? AND b.statement_amount IS NOT NULL AND b.due_date IS NOT NULL AND b.due_date <= ? AND b.paid_amount < b.statement_amount');
    $q->execute([$uid, $soon]);
    foreach ($q->fetchAll() as $b) {
        $left = (float)$b['statement_amount'] - (float)$b['paid_amount'];
        $lines[] = ($b['due_date'] < $today ? 'OVERDUE: ' : 'Due ' . date('j M', strtotime($b['due_date'])) . ': ') . ($b['name'] ?: 'Card') . ' bill, ' . $fmt($left) . ' left to pay';
    }
    // renewals and EMIs in the next 3 days, and recent price changes
    $q = $db->prepare('SELECT * FROM recurring WHERE user_id = ? AND active = 1');
    $q->execute([$uid]);
    foreach ($q->fetchAll() as $r) {
        if ($r['debit_day'] && (!$r['end_date'] || $r['end_date'] >= $today)) {
            for ($i = 0; $i <= 3; $i++) {
                $d = date('Y-m-d', strtotime("+$i days"));
                $dim = (int)date('t', strtotime($d));
                if ((int)date('j', strtotime($d)) === min((int)$r['debit_day'], $dim)) {
                    $step = FREQ_MONTHS[$r['frequency']] ?? 1;
                    $anchor = $r['start_date'] ? (int)date('n', strtotime($r['start_date'])) : (int)date('n', strtotime($d));
                    if ((((int)date('n', strtotime($d)) - $anchor) % $step + $step) % $step === 0)
                        $lines[] = 'Renews ' . date('j M', strtotime($d)) . ': ' . $r['name'] . ', ' . $fmt($r['amount']) . ($r['auto_log'] ? ' (will be added automatically)' : '');
                    break;
                }
            }
        }
        if ($r['price_changed_at'] && $r['price_changed_at'] >= date('Y-m-d', strtotime('-1 day')) && $r['previous_amount'] !== null && (float)$r['amount'] > (float)$r['previous_amount'])
            $lines[] = 'Price went up: ' . $r['name'] . ' from ' . $fmt($r['previous_amount']) . ' to ' . $fmt($r['amount']);
    }
    // budgets at 75%, 90% and 100%
    $spent = [];
    $q = $db->prepare("SELECT type, category, amount, splits FROM transactions WHERE user_id = ? AND `date` >= ? AND `date` <= ? AND type IN ('Expense','Refund')");
    $q->execute([$uid, "$month-01", date('Y-m-t')]);
    foreach ($q->fetchAll() as $t) {
        $sign = $t['type'] === 'Expense' ? 1 : -1; $amt = (float)$t['amount'];
        $sp = $t['splits'] ? json_decode($t['splits'], true) : null; $used = 0;
        if (is_array($sp)) foreach ($sp as $s) { $spent[$s['category']] = ($spent[$s['category']] ?? 0) + $sign * (float)$s['amount']; $used += (float)$s['amount']; }
        if ($amt - $used > 0.004) $spent[$t['category'] ?: 'Uncategorised'] = ($spent[$t['category'] ?: 'Uncategorised'] ?? 0) + $sign * ($amt - $used);
    }
    $q = $db->prepare('SELECT category, monthly_limit FROM budgets WHERE user_id = ? AND monthly_limit > 0');
    $q->execute([$uid]);
    foreach ($q->fetchAll() as $b) {
        $p = ($spent[$b['category']] ?? 0) / (float)$b['monthly_limit'];
        if ($p >= 0.75) $lines[] = 'Budget: ' . $b['category'] . ' is at ' . (int)floor($p * 100) . '% (' . $fmt($spent[$b['category']]) . ' of ' . $fmt($b['monthly_limit']) . ')';
    }
    if ($added) $lines[] = "$added EMI/subscription " . ($added === 1 ? 'entry was' : 'entries were') . ' added automatically.';

    if ($lines) {
        $from = $CFG['mail_from'] ?? 'no-reply@localhost';
        $body = 'Hi ' . ($u['full_name'] ?: 'there') . ",\n\nHere's what needs your attention in Tally Up today:\n\n- " . implode("\n- ", $lines)
            . "\n\nOpen Tally Up: " . rtrim($CFG['app_url'] ?? '', '/') . "\n\nTo stop these emails, turn off email alerts in Tally Up → Settings.";
        @mail($u['email'], 'Tally Up: ' . count($lines) . ' thing' . (count($lines) === 1 ? '' : 's') . ' to check today', $body, "From: Tally Up <$from>\r\nContent-Type: text/plain; charset=utf-8");
        $db->prepare('UPDATE users SET last_alert_date = ? WHERE id = ?')->execute([$today, $uid]);
    }
}
echo "Tally Up daily job finished " . now() . "\n";
