<?php
/*
 * TallyUp API — sign-up, sign-in and per-user data, backed by MySQL on Hostinger.
 * Every query is limited to the signed-in user's own rows.
 * Settings (database name, user, password) live in api/config.php, which is NOT in GitHub.
 */
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

// Only requests made by the TallyUp page are accepted (blocks cross-site form posts).
if (($_SERVER['HTTP_X_TALLYUP'] ?? '') !== '1') fail(400, 'Bad request.');

$configFile = __DIR__ . '/config.php';
if (!is_file($configFile)) firstTimeSetup($configFile);
$CFG = require $configFile;

$https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
session_name('tallyup');
session_set_cookie_params(['lifetime' => 60 * 60 * 24 * 30, 'path' => '/', 'secure' => $https, 'httponly' => true, 'samesite' => 'Lax']);
ini_set('session.gc_maxlifetime', (string)(60 * 60 * 24 * 30));
session_start();

$db = null;
$opts = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false, PDO::ATTR_TIMEOUT => 5];
if (!empty($CFG['dsn'])) {
    $db = new PDO($CFG['dsn'], null, null, $opts);
} else {
    // Try the saved host first, then the other Hostinger addresses; retry once for brief hiccups.
    $hosts = array_values(array_unique(array_merge([$CFG['db_host'] ?? 'localhost'], ['localhost', 'srv1498.hstgr.io', '127.0.0.1'])));
    $lastErr = null;
    for ($round = 0; $round < 2 && !$db; $round++) {
        foreach ($hosts as $h) {
            try { $db = new PDO("mysql:host=$h;dbname={$CFG['db_name']};charset=utf8mb4", $CFG['db_user'], $CFG['db_pass'], $opts); break; }
            catch (Throwable $e) { $lastErr = $e; }
        }
        if (!$db && $round === 0) usleep(700000);
    }
    if (!$db) {
        error_log('TallyUp DB connect failed: ' . ($lastErr ? $lastErr->getMessage() : 'unknown'));
        $denied = $lastErr && str_contains($lastErr->getMessage(), '1045'); // access denied = wrong password
        if (($_GET['action'] ?? '') === 'setup' || $denied) firstTimeSetup($configFile, true);
        fail(503, 'The database is not answering right now. Wait a minute and refresh the page. (Error ' . ($lastErr ? (int)($lastErr->errorInfo[1] ?? $lastErr->getCode()) : 0) . ')');
    }
}

// ---------- table definitions: column => type ----------
$T = [
    'accounts' => ['name' => 's', 'type' => 's', 'opening_balance' => 'n', 'credit_limit' => 'n', 'statement_day' => 'i', 'due_day' => 'i', 'limit_group' => 's', 'archived' => 'b', 'sort' => 'i'],
    'categories' => ['name' => 's', 'kind' => 's', 'sort' => 'i'],
    'transactions' => ['date' => 'd', 'description' => 's', 'type' => 's', 'category' => 's', 'from_account_id' => 'a', 'to_account_id' => 'a', 'amount' => 'n', 'notes' => 's'],
    'card_bills' => ['account_id' => 'a', 'statement_month' => 'd', 'statement_amount' => 'n', 'minimum_due' => 'n', 'due_date' => 'd', 'paid_amount' => 'n', 'notes' => 's'],
    'recurring' => ['name' => 's', 'kind' => 's', 'account_id' => 'a', 'amount' => 'n', 'frequency' => 's', 'debit_day' => 'i', 'start_date' => 'd', 'end_date' => 'd', 'active' => 'b', 'notes' => 's'],
    'investments' => ['name' => 's', 'type' => 's', 'platform' => 's', 'invested' => 'n', 'current_value' => 'n', 'interest_rate' => 'n', 'monthly_sip' => 'n', 'start_date' => 'd', 'maturity_date' => 'd', 'notes' => 's'],
    'ledger' => ['date' => 'd', 'person' => 's', 'direction' => 's', 'amount' => 'n', 'returned' => 'n', 'due_date' => 'd', 'notes' => 's'],
    'budgets' => ['category' => 's', 'monthly_limit' => 'n'],
];
$REQUIRED = ['accounts' => ['name', 'type'], 'categories' => ['name'], 'transactions' => ['type', 'amount'], 'card_bills' => ['account_id'],
    'recurring' => ['name', 'amount'], 'investments' => ['name'], 'ledger' => ['person', 'direction', 'amount'], 'budgets' => ['category']];
$ENUMS = ['accounts.type' => ['Bank', 'Credit', 'Cash', 'Wallet'], 'categories.kind' => ['expense', 'income', 'transfer'],
    'transactions.type' => ['Expense', 'Income', 'Refund', 'Transfer', 'Card Bill Payment', 'Investment'], 'recurring.kind' => ['EMI', 'Subscription'],
    'recurring.frequency' => ['Monthly', 'Quarterly', 'Half-yearly', 'Yearly'], 'ledger.direction' => ['Lent', 'Borrowed']];
$ORDER = ['accounts' => '`sort`, created_at', 'categories' => '`sort`, name', 'transactions' => '`date` DESC, created_at DESC', 'card_bills' => 'statement_month DESC',
    'recurring' => 'created_at', 'investments' => 'created_at', 'ledger' => 'created_at', 'budgets' => 'category'];

$DEFAULT_EXPENSE = ['Food & Dining', 'Groceries', 'Fuel & Transport', 'Shopping', 'Bills & Utilities', 'Rent', 'Health', 'Entertainment', 'Travel',
    'Education', 'Personal Care', 'EMI', 'Subscriptions', 'Gifts & Donations', 'Business', 'Other Expense'];
$DEFAULT_INCOME = ['Salary', 'Business Income', 'Interest', 'Cashback & Rewards', 'Other Income'];

$action = $_GET['action'] ?? '';
$in = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];

switch ($action) {
    case 'session':
        $u = currentUser();
        out(['user' => $u ? publicUser($u) : null]);

    case 'signup':
        $email = cleanEmail($in['email'] ?? '');
        $pw = (string)($in['password'] ?? '');
        $name = trim((string)($in['full_name'] ?? '')) ?: strstr($email, '@', true);
        if (strlen($pw) < 8) fail(422, 'Use a password of at least 8 characters.');
        $q = $db->prepare('SELECT id FROM users WHERE email = ?');
        $q->execute([$email]);
        if ($q->fetch()) fail(409, 'An account with this email already exists. Sign in instead, or reset your password.');
        $id = uuid();
        $db->beginTransaction();
        $db->prepare('INSERT INTO users (id, email, password_hash, full_name, currency, created_at) VALUES (?, ?, ?, ?, ?, ?)')
            ->execute([$id, $email, password_hash($pw, PASSWORD_DEFAULT), mb_substr($name, 0, 120), 'INR', now()]);
        $ci = $db->prepare('INSERT INTO categories (id, user_id, name, kind, `sort`) VALUES (?, ?, ?, ?, ?)');
        $bi = $db->prepare('INSERT INTO budgets (id, user_id, category, monthly_limit) VALUES (?, ?, ?, 0)');
        foreach ($DEFAULT_EXPENSE as $i => $c) { $ci->execute([uuid(), $id, $c, 'expense', $i]); $bi->execute([uuid(), $id, $c]); }
        foreach ($DEFAULT_INCOME as $i => $c) $ci->execute([uuid(), $id, $c, 'income', 50 + $i]);
        $ci->execute([uuid(), $id, 'Transfer / Payment', 'transfer', 99]);
        $db->commit();
        session_regenerate_id(true);
        $_SESSION['uid'] = $id;
        out(['user' => publicUser(userById($id))]);

    case 'signin':
        $email = cleanEmail($in['email'] ?? '');
        $since = date('Y-m-d H:i:s', time() - 900);
        $q = $db->prepare('SELECT COUNT(*) n FROM login_attempts WHERE email = ? AND attempted_at > ?');
        $q->execute([$email, $since]);
        if ((int)$q->fetch()['n'] >= 8) fail(429, 'Too many tries. Wait 15 minutes, or reset your password.');
        $q = $db->prepare('SELECT * FROM users WHERE email = ?');
        $q->execute([$email]);
        $u = $q->fetch();
        if (!$u || !password_verify((string)($in['password'] ?? ''), $u['password_hash'])) {
            $db->prepare('INSERT INTO login_attempts (email, attempted_at) VALUES (?, ?)')->execute([$email, now()]);
            usleep(400000);
            fail(401, 'That email and password don’t match. Check them or reset your password.');
        }
        $db->prepare('DELETE FROM login_attempts WHERE email = ?')->execute([$email]);
        if (password_needs_rehash($u['password_hash'], PASSWORD_DEFAULT))
            $db->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([password_hash((string)$in['password'], PASSWORD_DEFAULT), $u['id']]);
        session_regenerate_id(true);
        $_SESSION['uid'] = $u['id'];
        out(['user' => publicUser($u)]);

    case 'signout':
        $_SESSION = [];
        session_destroy();
        out(['ok' => true]);

    case 'forgot':
        $email = cleanEmail($in['email'] ?? '');
        $q = $db->prepare('SELECT id FROM users WHERE email = ?');
        $q->execute([$email]);
        if ($u = $q->fetch()) {
            $token = bin2hex(random_bytes(32));
            $db->prepare('DELETE FROM password_resets WHERE user_id = ?')->execute([$u['id']]);
            $db->prepare('INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)')
                ->execute([$u['id'], hash('sha256', $token), date('Y-m-d H:i:s', time() + 3600)]);
            $base = rtrim($CFG['app_url'] ?? '', '/');
            $link = $base . '/#/reset?token=' . $token;
            $from = $CFG['mail_from'] ?? ('no-reply@' . ($_SERVER['HTTP_HOST'] ?? 'localhost'));
            $app = $CFG['app_name'] ?? 'TallyUp';
            @mail($email, "Reset your $app password",
                "Someone asked to reset the password for your $app account.\n\nSet a new password here (the link works for 1 hour):\n$link\n\nIf this wasn't you, ignore this email. Your password stays the same.",
                "From: $app <$from>\r\nContent-Type: text/plain; charset=utf-8");
        }
        out(['ok' => true]); // same answer whether or not the email exists

    case 'reset':
        $token = (string)($in['token'] ?? '');
        $pw = (string)($in['password'] ?? '');
        if (strlen($pw) < 8) fail(422, 'Use a password of at least 8 characters.');
        $q = $db->prepare('SELECT user_id FROM password_resets WHERE token_hash = ? AND expires_at > ?');
        $q->execute([hash('sha256', $token), now()]);
        $r = $q->fetch();
        if (!$r) fail(400, 'This reset link has expired or was already used. Ask for a new one.');
        $db->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([password_hash($pw, PASSWORD_DEFAULT), $r['user_id']]);
        $db->prepare('DELETE FROM password_resets WHERE user_id = ?')->execute([$r['user_id']]);
        session_regenerate_id(true);
        $_SESSION['uid'] = $r['user_id'];
        out(['user' => publicUser(userById($r['user_id']))]);
}

// ---------- everything below needs a signed-in user ----------
$me = currentUser();
if (!$me) fail(401, 'Your session has ended. Sign in again.');
$uid = $me['id'];
if ($_SERVER['REQUEST_METHOD'] !== 'POST' && $action !== 'all') fail(405, 'Use POST.');

switch ($action) {
    case 'all':
        $res = [];
        foreach ($T as $t => $cols) {
            $q = $db->prepare("SELECT * FROM `$t` WHERE user_id = ? ORDER BY {$ORDER[$t]}");
            $q->execute([$uid]);
            $res[$t] = array_map(fn($r) => castRow($t, $r), $q->fetchAll());
        }
        out($res);

    case 'profile':
        if (isset($in['full_name']) || isset($in['currency'])) {
            $cur = in_array($in['currency'] ?? 'INR', ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD'], true) ? $in['currency'] : 'INR';
            $db->prepare('UPDATE users SET full_name = ?, currency = ? WHERE id = ?')->execute([mb_substr(trim((string)($in['full_name'] ?? '')), 0, 120), $cur, $uid]);
        }
        out(publicUser(userById($uid)));

    case 'password':
        $pw = (string)($in['password'] ?? '');
        if (strlen($pw) < 8) fail(422, 'Use a password of at least 8 characters.');
        $db->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([password_hash($pw, PASSWORD_DEFAULT), $uid]);
        out(['ok' => true]);

    case 'insert':
    case 'update':
        $t = table($in['table'] ?? '');
        $row = clean($t, $in['row'] ?? [], $action === 'insert');
        if ($action === 'insert') {
            $id = uuid();
            $row['id'] = $id; $row['user_id'] = $uid; $row['created_at'] = now();
            $cols = array_keys($row);
            $db->prepare("INSERT INTO `$t` (" . implode(',', array_map(fn($c) => "`$c`", $cols)) . ') VALUES (' . implode(',', array_fill(0, count($cols), '?')) . ')')
                ->execute(array_values($row));
        } else {
            $id = (string)($in['id'] ?? '');
            if ($row) {
                $sets = implode(',', array_map(fn($c) => "`$c` = ?", array_keys($row)));
                $q = $db->prepare("UPDATE `$t` SET $sets WHERE id = ? AND user_id = ?");
                $q->execute([...array_values($row), $id, $uid]);
            }
        }
        $q = $db->prepare("SELECT * FROM `$t` WHERE id = ? AND user_id = ?");
        $q->execute([$id, $uid]);
        $r = $q->fetch();
        if (!$r) fail(404, 'That entry no longer exists.');
        out(castRow($t, $r));

    case 'delete':
        $t = table($in['table'] ?? '');
        $id = (string)($in['id'] ?? '');
        if ($t === 'accounts') { // keep entries, just unlink them, like the Supabase version
            foreach (['transactions' => ['from_account_id', 'to_account_id'], 'recurring' => ['account_id']] as $tt => $cols)
                foreach ($cols as $c) $db->prepare("UPDATE `$tt` SET `$c` = NULL WHERE `$c` = ? AND user_id = ?")->execute([$id, $uid]);
            $db->prepare('DELETE FROM card_bills WHERE account_id = ? AND user_id = ?')->execute([$id, $uid]);
        }
        $db->prepare("DELETE FROM `$t` WHERE id = ? AND user_id = ?")->execute([$id, $uid]);
        out(['ok' => true]);

    case 'wipe':
        foreach (['transactions', 'card_bills', 'recurring', 'investments', 'ledger', 'accounts'] as $t)
            $db->prepare("DELETE FROM `$t` WHERE user_id = ?")->execute([$uid]);
        out(['ok' => true]);

    case 'delete_account':
        foreach (array_keys($T) as $t) $db->prepare("DELETE FROM `$t` WHERE user_id = ?")->execute([$uid]);
        $db->prepare('DELETE FROM password_resets WHERE user_id = ?')->execute([$uid]);
        $db->prepare('DELETE FROM users WHERE id = ?')->execute([$uid]);
        $_SESSION = [];
        session_destroy();
        out(['ok' => true]);
}
fail(404, 'Unknown action.');

// ---------- helpers ----------
function out($data): never { echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION); exit; }
function fail(int $code, string $msg): never { http_response_code($code); echo json_encode(['error' => $msg], JSON_UNESCAPED_UNICODE); exit; }
function now(): string { return date('Y-m-d H:i:s'); }
function uuid(): string { $b = random_bytes(16); $b[6] = chr(ord($b[6]) & 0x0f | 0x40); $b[8] = chr(ord($b[8]) & 0x3f | 0x80); return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4)); }
function cleanEmail($e): string { $e = strtolower(trim((string)$e)); if (!filter_var($e, FILTER_VALIDATE_EMAIL) || strlen($e) > 190) fail(422, 'Enter a valid email address.'); return $e; }
function userById(string $id) { global $db; $q = $db->prepare('SELECT * FROM users WHERE id = ?'); $q->execute([$id]); return $q->fetch(); }
function currentUser() { return empty($_SESSION['uid']) ? null : (userById($_SESSION['uid']) ?: null); }
function publicUser($u): array { return ['id' => $u['id'], 'email' => $u['email'], 'full_name' => $u['full_name'], 'currency' => $u['currency'] ?: 'INR']; }
function table($t): string { global $T; if (!isset($T[$t])) fail(400, 'Unknown table.'); return $t; }
function clean(string $t, $row, bool $isNew): array {
    global $T, $REQUIRED, $ENUMS, $db, $uid;
    if (!is_array($row)) fail(400, 'Bad data.');
    $out = [];
    foreach ($T[$t] as $c => $type) {
        if (!array_key_exists($c, $row)) continue;
        $v = $row[$c];
        if ($v === '' || $v === null) { $out[$c] = $type === 'b' ? 0 : null; continue; }
        switch ($type) {
            case 'n': if (!is_numeric($v)) fail(422, "“$c” must be a number."); $v = round((float)$v, 5); break;
            case 'i': if (!is_numeric($v)) fail(422, "“$c” must be a whole number."); $v = (int)$v; break;
            case 'b': $v = $v ? 1 : 0; break;
            case 'd': $v = substr((string)$v, 0, 10); if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $v)) fail(422, "“$c” must be a date."); break;
            case 'a': // an account id must belong to this user
                $q = $db->prepare('SELECT 1 FROM accounts WHERE id = ? AND user_id = ?'); $q->execute([(string)$v, $uid]);
                $v = $q->fetch() ? (string)$v : null; break;
            default: $v = mb_substr(trim((string)$v), 0, 500);
        }
        if (isset($ENUMS["$t.$c"]) && $v !== null && !in_array($v, $ENUMS["$t.$c"], true)) fail(422, "“$v” is not allowed for $c.");
        $out[$c] = $v;
    }
    if ($isNew) foreach ($REQUIRED[$t] as $c) if (!isset($out[$c]) || $out[$c] === null || $out[$c] === '') fail(422, "Fill in $c.");
    return $out;
}
function castRow(string $t, array $r): array {
    global $T;
    unset($r['user_id']);
    foreach ($T[$t] as $c => $type) {
        if (!array_key_exists($c, $r) || $r[$c] === null) continue;
        if ($type === 'n') $r[$c] = (float)$r[$c];
        elseif ($type === 'i') $r[$c] = (int)$r[$c];
        elseif ($type === 'b') $r[$c] = (bool)$r[$c];
        elseif ($type === 'd') $r[$c] = substr((string)$r[$c], 0, 10);
    }
    return $r;
}

/*
 * First-time setup: runs only while api/config.php does not exist.
 * The database name and user are fixed below, so setup only succeeds with the real password
 * for THIS database. It creates the tables, writes config.php, and is then switched off for good.
 */
function firstTimeSetup(string $configFile, bool $reconnect = false): never {
    $DB_NAME = 'u250373472_tallyup';
    $DB_USER = 'u250373472_tallyup';
    $HOSTS = ['localhost', 'srv1498.hstgr.io', '127.0.0.1'];
    if (($_GET['action'] ?? '') !== 'setup') {
        http_response_code(503);
        echo json_encode(['error' => $reconnect ? 'The saved database password no longer works.' : 'TallyUp needs a one-time setup.', 'setup' => true, 'reconnect' => $reconnect]);
        exit;
    }
    $in = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
    $pass = (string)($in['password'] ?? '');
    if ($pass === '') fail(422, 'Enter the database password.');
    $pdo = null; $host = null;
    foreach ($HOSTS as $h) {
        try {
            $pdo = new PDO("mysql:host=$h;dbname=$DB_NAME;charset=utf8mb4", $DB_USER, $pass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_TIMEOUT => 5]);
            $host = $h; break;
        } catch (Throwable $e) { $pdo = null; }
    }
    if (!$pdo) { usleep(800000); fail(401, 'That password didn’t work. Check it in hPanel → Databases (or set a new one with “Change password”) and try again.'); }
    $schema = @file_get_contents(dirname(__DIR__) . '/mysql/schema.sql');
    if ($schema === false) fail(500, 'mysql/schema.sql is missing on the server. Deploy the site again from Git.');
    $schema = preg_replace('/^\s*--.*$/m', '', $schema);
    foreach (array_filter(array_map('trim', explode(';', $schema))) as $stmt) $pdo->exec($stmt);
    $proto = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
    $cfg = ['db_host' => $host, 'db_name' => $DB_NAME, 'db_user' => $DB_USER, 'db_pass' => $pass,
        'app_url' => $proto . '://' . ($_SERVER['HTTP_HOST'] ?? 'tallyup.sanskar.pro'), 'app_name' => 'TallyUp',
        'mail_from' => 'no-reply@' . preg_replace('/^[^.]+\.(?=[^.]+\.[^.]+$)/', '', $_SERVER['HTTP_HOST'] ?? 'sanskar.pro')];
    $php = "<?php\n// Written by TallyUp setup. Keeps your database password on this server only (not in GitHub).\nreturn " . var_export($cfg, true) . ";\n";
    if (@file_put_contents($configFile, $php, LOCK_EX) === false)
        fail(500, 'Could not save api/config.php. In hPanel → File Manager, make sure the api folder can be written to, then try again.');
    @chmod($configFile, 0600);
    out(['ok' => true]);
}
