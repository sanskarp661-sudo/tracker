<?php
/*
 * TallyUp shared server code: database connection, migrations, table rules and helpers.
 * Used by index.php (the website's API) and cron.php (daily alerts, auto-logging and backups).
 */
declare(strict_types=1);
date_default_timezone_set('Asia/Kolkata');

const TU_DB_NAME = 'u250373472_tallyup';
const TU_DB_USER = 'u250373472_tallyup';
const TU_HOSTS = ['localhost', 'srv1498.hstgr.io', '127.0.0.1'];

// ---------- table rules: column => type ----------
// s text, n number, i whole number, b yes/no, d date, a account id (must be the user's), j JSON list
$T = [
    'accounts' => ['name' => 's', 'type' => 's', 'opening_balance' => 'n', 'credit_limit' => 'n', 'statement_day' => 'i', 'due_day' => 'i', 'limit_group' => 's',
        'archived' => 'b', 'sort' => 'i', 'interest_rate' => 'n', 'min_payment' => 'n', 'last4' => 's', 'network' => 's', 'card_kind' => 's', 'card_color' => 's', 'card_image' => 's', 'card_style' => 's', 'bank_logo' => 's'],
    'categories' => ['name' => 's', 'kind' => 's', 'sort' => 'i', 'grp' => 's'],
    'transactions' => ['date' => 'd', 'description' => 's', 'type' => 's', 'category' => 's', 'from_account_id' => 'a', 'to_account_id' => 'a', 'amount' => 'n', 'notes' => 's',
        'tags' => 's', 'splits' => 'j', 'currency' => 's', 'original_amount' => 'n', 'fx_rate' => 'n', 'tax_section' => 's', 'attachment_id' => 's', 'recurring_id' => 's'],
    'card_bills' => ['account_id' => 'a', 'statement_month' => 'd', 'statement_amount' => 'n', 'minimum_due' => 'n', 'due_date' => 'd', 'paid_amount' => 'n', 'notes' => 's'],
    'recurring' => ['name' => 's', 'kind' => 's', 'account_id' => 'a', 'amount' => 'n', 'frequency' => 's', 'debit_day' => 'i', 'start_date' => 'd', 'end_date' => 'd', 'active' => 'b', 'notes' => 's',
        'auto_log' => 'b', 'last_logged' => 'd', 'previous_amount' => 'n', 'price_changed_at' => 'd'],
    'investments' => ['name' => 's', 'type' => 's', 'platform' => 's', 'invested' => 'n', 'current_value' => 'n', 'interest_rate' => 'n', 'monthly_sip' => 'n', 'start_date' => 'd', 'maturity_date' => 'd',
        'notes' => 's', 'tax_section' => 's'],
    'ledger' => ['date' => 'd', 'person' => 's', 'direction' => 's', 'amount' => 'n', 'returned' => 'n', 'due_date' => 'd', 'notes' => 's'],
    'budgets' => ['category' => 's', 'monthly_limit' => 'n', 'rollover' => 'b'],
    'goals' => ['name' => 's', 'target' => 'n', 'saved' => 'n', 'target_date' => 'd', 'account_id' => 'a', 'notes' => 's', 'investment_ids' => 's'],
    'rules' => ['match_text' => 's', 'category' => 's', 'tags' => 's', 'type' => 's', 'sort' => 'i'],
    'snapshots' => ['month' => 's', 'assets' => 'n', 'obligations' => 'n', 'net_worth' => 'n', 'liquid' => 'n', 'invested' => 'n'],
];
$SERVER_ONLY = ['recurring' => ['previous_amount', 'price_changed_at', 'last_logged']]; // set by the server, not by the page
$REQUIRED = ['accounts' => ['name', 'type'], 'categories' => ['name'], 'transactions' => ['type', 'amount'], 'card_bills' => ['account_id'],
    'recurring' => ['name', 'amount'], 'investments' => ['name'], 'ledger' => ['person', 'direction', 'amount'], 'budgets' => ['category'],
    'goals' => ['name', 'target'], 'rules' => ['match_text'], 'snapshots' => ['month']];
$ENUMS = ['accounts.type' => ['Bank', 'Credit', 'Cash', 'Wallet', 'Loan'], 'accounts.network' => ['Visa', 'Mastercard', 'RuPay', 'Amex', 'Diners', 'Other'], 'accounts.card_kind' => ['Credit card', 'Pay later', 'Credit line'], 'categories.kind' => ['expense', 'income', 'transfer'],
    'categories.grp' => ['Needs', 'Wants', 'Savings'],
    'transactions.type' => ['Expense', 'Income', 'Refund', 'Transfer', 'Card Bill Payment', 'Investment'], 'recurring.kind' => ['EMI', 'Subscription'],
    'recurring.frequency' => ['Monthly', 'Quarterly', 'Half-yearly', 'Yearly'], 'ledger.direction' => ['Lent', 'Borrowed'],
    'rules.type' => ['Expense', 'Income', 'Refund', 'Transfer', 'Card Bill Payment', 'Investment']];
$ORDER = ['accounts' => '`sort`, created_at', 'categories' => '`sort`, name', 'transactions' => '`date` DESC, created_at DESC', 'card_bills' => 'statement_month DESC',
    'recurring' => 'created_at', 'investments' => 'created_at', 'ledger' => 'created_at', 'budgets' => 'category', 'goals' => 'created_at', 'rules' => '`sort`, created_at',
    'snapshots' => 'month'];
const FREQ_MONTHS = ['Monthly' => 1, 'Quarterly' => 3, 'Half-yearly' => 6, 'Yearly' => 12];

// ---------- connection ----------
function tu_connect(array $CFG): array {
    $opts = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false, PDO::ATTR_TIMEOUT => 5];
    if (!empty($CFG['dsn'])) return [new PDO($CFG['dsn'], null, null, $opts), null];
    $hosts = array_values(array_unique(array_merge([$CFG['db_host'] ?? 'localhost'], TU_HOSTS)));
    $last = null;
    for ($round = 0; $round < 2; $round++) {
        foreach ($hosts as $h) {
            try { return [new PDO("mysql:host=$h;dbname={$CFG['db_name']};charset=utf8mb4", $CFG['db_user'], $CFG['db_pass'], $opts), null]; }
            catch (Throwable $e) { $last = $e; }
        }
        if ($round === 0) usleep(700000);
    }
    return [null, $last];
}
function isSqlite(PDO $db): bool { return $db->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite'; }
function ddl(PDO $db, string $sql): void {
    if (isSqlite($db)) {
        $sql = preg_replace('/\)\s*ENGINE=[^;]*$/s', ')', $sql);
        $sql = str_replace('BIGINT AUTO_INCREMENT PRIMARY KEY', 'INTEGER PRIMARY KEY AUTOINCREMENT', $sql);
        $sql = preg_replace('/,\s*INDEX \([^)]*\)/', '', $sql);
        $sql = preg_replace('/UNIQUE KEY \w+ \(/', 'UNIQUE (', $sql);
    }
    $db->exec($sql);
}

// ---------- migrations: bring an older database up to date, once ----------
const TU_AI_MODEL = 'claude-sonnet-5-5';
const TU_SCHEMA_VERSION = 7;
function migrate(PDO $db): void {
    $E = ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    ddl($db, "CREATE TABLE IF NOT EXISTS meta (k VARCHAR(64) PRIMARY KEY, v VARCHAR(255) NOT NULL)$E");
    $v = (int)($db->query("SELECT v FROM meta WHERE k = 'schema'")->fetchColumn() ?: 1);
    if ($v >= TU_SCHEMA_VERSION) return;
    if ($v < 2) {
        $cols = [
            ['accounts', 'interest_rate', 'DECIMAL(8,5) NULL'], ['accounts', 'min_payment', 'DECIMAL(14,2) NULL'], ['accounts', 'last4', 'VARCHAR(8) NULL'],
            ['categories', 'grp', 'VARCHAR(10) NULL'],
            ['transactions', 'tags', 'VARCHAR(500) NULL'], ['transactions', 'splits', 'TEXT NULL'], ['transactions', 'currency', 'VARCHAR(3) NULL'],
            ['transactions', 'original_amount', 'DECIMAL(14,2) NULL'], ['transactions', 'fx_rate', 'DECIMAL(16,6) NULL'], ['transactions', 'tax_section', 'VARCHAR(40) NULL'],
            ['transactions', 'attachment_id', 'CHAR(36) NULL'], ['transactions', 'recurring_id', 'CHAR(36) NULL'],
            ['recurring', 'auto_log', 'TINYINT(1) NOT NULL DEFAULT 0'], ['recurring', 'last_logged', 'DATE NULL'], ['recurring', 'previous_amount', 'DECIMAL(14,2) NULL'],
            ['recurring', 'price_changed_at', 'DATE NULL'],
            ['investments', 'tax_section', 'VARCHAR(40) NULL'],
            ['budgets', 'rollover', 'TINYINT(1) NOT NULL DEFAULT 0'],
            ['users', 'alerts_email', 'TINYINT(1) NOT NULL DEFAULT 1'], ['users', 'last_alert_date', 'DATE NULL'],
        ];
        foreach ($cols as [$t, $c, $def]) {
            try { $db->exec("ALTER TABLE `$t` ADD COLUMN `$c` $def"); } catch (Throwable $e) { /* already there */ }
        }
        $tables = [
            "CREATE TABLE IF NOT EXISTS goals (id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL, name VARCHAR(500) NOT NULL, target DECIMAL(14,2) NOT NULL, saved DECIMAL(14,2) NOT NULL DEFAULT 0,
              target_date DATE NULL, account_id CHAR(36) NULL, notes VARCHAR(500) NULL, created_at DATETIME NOT NULL, INDEX (user_id))$E",
            "CREATE TABLE IF NOT EXISTS rules (id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL, match_text VARCHAR(500) NOT NULL, category VARCHAR(190) NULL, tags VARCHAR(500) NULL,
              type VARCHAR(20) NULL, `sort` INT NOT NULL DEFAULT 0, created_at DATETIME NOT NULL, INDEX (user_id))$E",
            "CREATE TABLE IF NOT EXISTS snapshots (id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL, month CHAR(7) NOT NULL, assets DECIMAL(16,2) NULL, obligations DECIMAL(16,2) NULL,
              net_worth DECIMAL(16,2) NULL, liquid DECIMAL(16,2) NULL, invested DECIMAL(16,2) NULL, created_at DATETIME NOT NULL, UNIQUE KEY user_month (user_id, month))$E",
            "CREATE TABLE IF NOT EXISTS shares (id CHAR(36) PRIMARY KEY, owner_id CHAR(36) NOT NULL, member_email VARCHAR(190) NOT NULL, role VARCHAR(10) NOT NULL DEFAULT 'viewer',
              created_at DATETIME NOT NULL, UNIQUE KEY owner_member (owner_id, member_email))$E",
            "CREATE TABLE IF NOT EXISTS attachments (id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL, filename VARCHAR(255) NOT NULL, mime VARCHAR(100) NOT NULL, size INT NOT NULL,
              created_at DATETIME NOT NULL, INDEX (user_id))$E",
        ];
        foreach ($tables as $sql) ddl($db, $sql);
    }
    if ($v < 3) {
        try { $db->exec('ALTER TABLE `goals` ADD COLUMN `investment_ids` VARCHAR(1000) NULL'); } catch (Throwable $e) { /* already there */ }
    }
    if ($v < 4) {
        foreach (['network' => 'VARCHAR(20) NULL', 'card_kind' => 'VARCHAR(20) NULL', 'card_color' => 'VARCHAR(20) NULL'] as $c => $def)
            try { $db->exec("ALTER TABLE `accounts` ADD COLUMN `$c` $def"); } catch (Throwable $e) { /* already there */ }
    }
    if ($v < 7) {
        try { $db->exec('ALTER TABLE `accounts` ADD COLUMN `bank_logo` CHAR(36) NULL'); } catch (Throwable $e) { /* already there */ }
    }
    if ($v < 6) {
        try { $db->exec('ALTER TABLE `accounts` ADD COLUMN `card_style` VARCHAR(20) NULL'); } catch (Throwable $e) { /* already there */ }
    }
    if ($v < 5) {
        try { $db->exec('ALTER TABLE `accounts` ADD COLUMN `card_image` CHAR(36) NULL'); } catch (Throwable $e) { /* already there */ }
    }
    $db->prepare('DELETE FROM meta WHERE k = ?')->execute(['schema']);
    $db->prepare('INSERT INTO meta (k, v) VALUES (?, ?)')->execute(['schema', (string)TU_SCHEMA_VERSION]);
}

// ---------- helpers ----------
function now(): string { return date('Y-m-d H:i:s'); }
function today(): string { return date('Y-m-d'); }
function uuid(): string { $b = random_bytes(16); $b[6] = chr(ord($b[6]) & 0x0f | 0x40); $b[8] = chr(ord($b[8]) & 0x3f | 0x80); return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4)); }
function castRow(string $t, array $r): array {
    global $T;
    unset($r['user_id']);
    foreach ($T[$t] as $c => $type) {
        if (!array_key_exists($c, $r) || $r[$c] === null) continue;
        if ($type === 'n') $r[$c] = (float)$r[$c];
        elseif ($type === 'i') $r[$c] = (int)$r[$c];
        elseif ($type === 'b') $r[$c] = (bool)$r[$c];
        elseif ($type === 'd') $r[$c] = substr((string)$r[$c], 0, 10);
        elseif ($type === 'j') { $d = json_decode((string)$r[$c], true); $r[$c] = is_array($d) ? $d : null; }
    }
    return $r;
}
// A due date in a month, clamped to the month's last day (e.g. day 31 in February).
function dayIn(int $y, int $m, int $day): string {
    $last = (int)date('t', mktime(0, 0, 0, $m, 1, $y));
    return sprintf('%04d-%02d-%02d', $y, $m, min($day, $last));
}
function addMonthsYM(int $y, int $m, int $n): array { $t = $y * 12 + ($m - 1) + $n; return [intdiv($t, 12), $t % 12 + 1]; }

// Log charges for EMIs/subscriptions marked "add automatically", from the last logged date up to today.
function autoLog(PDO $db, string $uid): int {
    $q = $db->prepare('SELECT * FROM recurring WHERE user_id = ? AND auto_log = 1 AND active = 1 AND account_id IS NOT NULL AND debit_day IS NOT NULL');
    $q->execute([$uid]);
    $added = 0; $today = today();
    foreach ($q->fetchAll() as $r) {
        $step = FREQ_MONTHS[$r['frequency']] ?? 1;
        $day = (int)$r['debit_day'];
        if ($r['last_logged']) { [$y, $m] = array_map('intval', explode('-', substr($r['last_logged'], 0, 7))); [$y, $m] = addMonthsYM($y, $m, $step); }
        elseif ($r['start_date']) { [$y, $m] = array_map('intval', explode('-', substr($r['start_date'], 0, 7))); }
        else { $y = (int)date('Y'); $m = (int)date('n'); }
        $last = null; $guard = 0;
        while ($guard++ < 120) {
            $due = dayIn($y, $m, $day);
            if ($due > $today) break;
            if ($r['end_date'] && $due > substr($r['end_date'], 0, 10)) break;
            if (!$r['start_date'] || $due >= substr($r['start_date'], 0, 10)) {
                $db->prepare('INSERT INTO transactions (id, user_id, `date`, description, type, category, from_account_id, amount, notes, recurring_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
                    ->execute([uuid(), $uid, $due, $r['name'], 'Expense', $r['kind'] === 'EMI' ? 'EMI' : 'Subscriptions', $r['account_id'], $r['amount'], 'Added automatically', $r['id'], now()]);
                $added++; $last = $due;
            }
            [$y, $m] = addMonthsYM($y, $m, $step);
        }
        if ($last) $db->prepare('UPDATE recurring SET last_logged = ? WHERE id = ?')->execute([$last, $r['id']]);
    }
    return $added;
}

// ---------- encrypted backups ----------
function backupKey(array $CFG): string { return hash('sha256', ($CFG['db_pass'] ?? $CFG['dsn'] ?? 'tallyup') . '|tallyup-backup', true); }
function backupDir(string $uid): string { return __DIR__ . '/backups/' . preg_replace('/[^a-f0-9-]/', '', $uid); }
function exportUser(PDO $db, string $uid): array {
    global $T, $ORDER;
    $out = [];
    foreach ($T as $t => $_) { $q = $db->prepare("SELECT * FROM `$t` WHERE user_id = ? ORDER BY {$ORDER[$t]}"); $q->execute([$uid]); $out[$t] = array_map(fn($r) => castRow($t, $r), $q->fetchAll()); }
    return $out;
}
function writeBackup(PDO $db, array $CFG, string $uid): void {
    $dir = backupDir($uid);
    if (!is_dir($dir)) @mkdir($dir, 0700, true);
    $json = json_encode(['app' => 'TallyUp', 'exported' => now(), 'data' => exportUser($db, $uid)], JSON_UNESCAPED_UNICODE);
    $iv = random_bytes(12); $tag = '';
    $enc = openssl_encrypt($json, 'aes-256-gcm', backupKey($CFG), OPENSSL_RAW_DATA, $iv, $tag);
    file_put_contents("$dir/" . today() . '.tub', $iv . $tag . $enc, LOCK_EX);
    $files = glob("$dir/*.tub"); sort($files);
    while (count($files) > 14) @unlink(array_shift($files));
}
function readBackup(array $CFG, string $uid, string $date): ?string {
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) return null;
    $raw = @file_get_contents(backupDir($uid) . "/$date.tub");
    if ($raw === false || strlen($raw) < 29) return null;
    $out = openssl_decrypt(substr($raw, 28), 'aes-256-gcm', backupKey($CFG), OPENSSL_RAW_DATA, substr($raw, 0, 12), substr($raw, 12, 16));
    return $out === false ? null : $out;
}
