<?php
/*
 * Tally Up API — sign-up, sign-in and per-user data, backed by MySQL on Hostinger.
 * Every query is limited to the signed-in user's own rows, or to a book someone shared with them.
 * The database password lives in api/config.php, which is NOT in GitHub.
 */
declare(strict_types=1);
require __DIR__ . '/lib.php';

$action = $_GET['action'] ?? '';
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');
if ($action !== 'file') header('Content-Type: application/json; charset=utf-8');

// Only requests made by the Tally Up page are accepted (blocks cross-site form posts). Receipt downloads are read-only.
if ($action !== 'file' && ($_SERVER['HTTP_X_TALLYUP'] ?? '') !== '1') fail(400, 'Bad request.');

$configFile = __DIR__ . '/config.php';
if (!is_file($configFile)) firstTimeSetup($configFile);
$CFG = require $configFile;

$https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
session_name('tallyup');
session_set_cookie_params(['lifetime' => 60 * 60 * 24 * 30, 'path' => '/', 'secure' => $https, 'httponly' => true, 'samesite' => 'Lax']);
ini_set('session.gc_maxlifetime', (string)(60 * 60 * 24 * 30));
session_start();

[$db, $lastErr] = tu_connect($CFG);
if (!$db) {
    error_log('Tally Up DB connect failed: ' . ($lastErr ? $lastErr->getMessage() : 'unknown'));
    $denied = $lastErr && str_contains($lastErr->getMessage(), '1045'); // access denied = wrong password
    if ($action === 'setup' || $denied) firstTimeSetup($configFile, true);
    fail(503, 'The database is not answering right now. Wait a minute and refresh the page. (Error ' . ($lastErr ? (int)($lastErr->errorInfo[1] ?? $lastErr->getCode()) : 0) . ')');
}
migrate($db);

$DEFAULT_EXPENSE = ['Food & Dining', 'Groceries', 'Fuel & Transport', 'Shopping', 'Bills & Utilities', 'Rent', 'Health', 'Entertainment', 'Travel',
    'Education', 'Personal Care', 'EMI', 'Subscriptions', 'Gifts & Donations', 'Business', 'Other Expense'];
$DEFAULT_INCOME = ['Salary', 'Business Income', 'Interest', 'Cashback & Rewards', 'Other Income'];
$in = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];

switch ($action) {
    case 'setup':
        out(['ok' => true]); // already set up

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
        $q = $db->prepare('SELECT COUNT(*) n FROM login_attempts WHERE email = ? AND attempted_at > ?');
        $q->execute([$email, date('Y-m-d H:i:s', time() - 900)]);
        if ((int)$q->fetch()['n'] >= 8) fail(429, 'Too many tries. Wait 15 minutes, or reset your password.');
        $q = $db->prepare('SELECT * FROM users WHERE email = ?');
        $q->execute([$email]);
        $u = $q->fetch();
        if (!$u || !password_verify((string)($in['password'] ?? ''), $u['password_hash'])) {
            $db->prepare('INSERT INTO login_attempts (email, attempted_at) VALUES (?, ?)')->execute([$email, now()]);
            usleep(400000);
            fail(401, 'That email and password don’t match. Check them, or create an account if you haven’t yet.');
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
            $link = rtrim($CFG['app_url'] ?? '', '/') . '/#/reset?token=' . $token;
            sendMail($email, 'Reset your Tally Up password',
                "Someone asked to reset the password for your Tally Up account.\n\nSet a new password here (the link works for 1 hour):\n$link\n\nIf this wasn't you, ignore this email. Your password stays the same.");
        }
        out(['ok' => true]); // same answer whether or not the email exists

    case 'reset':
        $pw = (string)($in['password'] ?? '');
        if (strlen($pw) < 8) fail(422, 'Use a password of at least 8 characters.');
        $q = $db->prepare('SELECT user_id FROM password_resets WHERE token_hash = ? AND expires_at > ?');
        $q->execute([hash('sha256', (string)($in['token'] ?? '')), now()]);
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

// Which book: your own, or one shared with you (X-Book header = owner's id).
$uid = $me['id']; $role = 'owner';
$book = (string)($_SERVER['HTTP_X_BOOK'] ?? ($_GET['book'] ?? ''));
if ($book !== '' && $book !== $me['id']) {
    $q = $db->prepare('SELECT role FROM shares WHERE owner_id = ? AND member_email = ?');
    $q->execute([$book, $me['email']]);
    $s = $q->fetch();
    if (!$s) fail(403, 'This book is no longer shared with you.');
    $uid = $book; $role = $s['role'] === 'editor' ? 'editor' : 'viewer';
}
$canWrite = $role !== 'viewer';
$readOnlyGet = ['all', 'file', 'fx', 'backups', 'backup_get', 'books', 'shares', 'server_info', 'ai_status'];
if ($_SERVER['REQUEST_METHOD'] !== 'POST' && !in_array($action, $readOnlyGet, true)) fail(405, 'Use POST.');

switch ($action) {
    case 'all':
        $res = exportUser($db, $uid);
        $res['_book'] = ['owner_id' => $uid, 'role' => $role];
        out($res);

    case 'books':
        $q = $db->prepare('SELECT s.owner_id, s.role, u.full_name, u.email FROM shares s JOIN users u ON u.id = s.owner_id WHERE s.member_email = ?');
        $q->execute([$me['email']]);
        out(['own' => ['owner_id' => $me['id'], 'name' => $me['full_name'] ?: $me['email']], 'shared' => $q->fetchAll()]);

    case 'shares':
        $q = $db->prepare('SELECT id, member_email, role, created_at FROM shares WHERE owner_id = ? ORDER BY created_at');
        $q->execute([$me['id']]);
        out($q->fetchAll());

    case 'share_add':
        $email = cleanEmail($in['email'] ?? '');
        if ($email === $me['email']) fail(422, 'That’s your own email.');
        $r = ($in['role'] ?? 'viewer') === 'editor' ? 'editor' : 'viewer';
        $db->prepare('DELETE FROM shares WHERE owner_id = ? AND member_email = ?')->execute([$me['id'], $email]);
        $db->prepare('INSERT INTO shares (id, owner_id, member_email, role, created_at) VALUES (?, ?, ?, ?, ?)')->execute([uuid(), $me['id'], $email, $r, now()]);
        $who = $me['full_name'] ?: $me['email'];
        sendMail($email, "$who shared their Tally Up with you",
            "$who added you to their Tally Up as " . ($r === 'editor' ? 'an editor (you can add and change entries)' : 'a viewer (you can look, not change)') . ".\n\n"
            . "Sign in or create an account with this email address at " . rtrim($CFG['app_url'] ?? '', '/') . " and pick their name from the book switcher at the top.");
        out(['ok' => true]);

    case 'share_remove':
        $db->prepare('DELETE FROM shares WHERE id = ? AND owner_id = ?')->execute([(string)($in['id'] ?? ''), $me['id']]);
        out(['ok' => true]);

    case 'profile':
        if (isset($in['full_name']) || isset($in['currency']) || isset($in['alerts_email'])) {
            $cur = in_array($in['currency'] ?? $me['currency'], ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD'], true) ? ($in['currency'] ?? $me['currency']) : 'INR';
            $db->prepare('UPDATE users SET full_name = ?, currency = ?, alerts_email = ? WHERE id = ?')
                ->execute([mb_substr(trim((string)($in['full_name'] ?? $me['full_name'])), 0, 120), $cur, isset($in['alerts_email']) ? ($in['alerts_email'] ? 1 : 0) : (int)$me['alerts_email'], $me['id']]);
        }
        out(publicUser(userById($me['id'])));

    case 'password':
        $pw = (string)($in['password'] ?? '');
        if (strlen($pw) < 8) fail(422, 'Use a password of at least 8 characters.');
        $db->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([password_hash($pw, PASSWORD_DEFAULT), $me['id']]);
        out(['ok' => true]);

    case 'insert':
    case 'update':
        if (!$canWrite) fail(403, 'You can view this book but not change it.');
        $t = table($in['table'] ?? '');
        $row = clean($t, $in['row'] ?? [], $action === 'insert');
        if ($action === 'insert') {
            $id = uuid();
            $row['id'] = $id; $row['user_id'] = $uid; $row['created_at'] = now();
            insertRow($t, $row);
        } else {
            $id = (string)($in['id'] ?? '');
            if ($t === 'recurring' && array_key_exists('amount', $row)) { // remember price changes
                $q = $db->prepare('SELECT amount FROM recurring WHERE id = ? AND user_id = ?'); $q->execute([$id, $uid]);
                $old = $q->fetchColumn();
                if ($old !== false && $row['amount'] !== null && abs((float)$old - (float)$row['amount']) > 0.004) { $row['previous_amount'] = (float)$old; $row['price_changed_at'] = today(); }
            }
            if ($row) {
                $sets = implode(',', array_map(fn($c) => "`$c` = ?", array_keys($row)));
                $db->prepare("UPDATE `$t` SET $sets WHERE id = ? AND user_id = ?")->execute([...array_values($row), $id, $uid]);
            }
        }
        $q = $db->prepare("SELECT * FROM `$t` WHERE id = ? AND user_id = ?");
        $q->execute([$id, $uid]);
        $r = $q->fetch();
        if (!$r) fail(404, 'That entry no longer exists.');
        out(castRow($t, $r));

    case 'bulk_insert': // several rows at once (imports)
        if (!$canWrite) fail(403, 'You can view this book but not change it.');
        $t = table($in['table'] ?? '');
        $rows = array_slice(is_array($in['rows'] ?? null) ? $in['rows'] : [], 0, 2000);
        $db->beginTransaction();
        $n = 0;
        foreach ($rows as $raw) { $row = clean($t, $raw, true); $row['id'] = uuid(); $row['user_id'] = $uid; $row['created_at'] = now(); insertRow($t, $row); $n++; }
        $db->commit();
        out(['inserted' => $n]);

    case 'delete':
        if (!$canWrite) fail(403, 'You can view this book but not change it.');
        $t = table($in['table'] ?? '');
        $id = (string)($in['id'] ?? '');
        if ($t === 'accounts') { // keep entries, just unlink them
            foreach (['transactions' => ['from_account_id', 'to_account_id'], 'recurring' => ['account_id'], 'goals' => ['account_id']] as $tt => $cols)
                foreach ($cols as $c) $db->prepare("UPDATE `$tt` SET `$c` = NULL WHERE `$c` = ? AND user_id = ?")->execute([$id, $uid]);
            $db->prepare('DELETE FROM card_bills WHERE account_id = ? AND user_id = ?')->execute([$id, $uid]);
        }
        if ($t === 'transactions') {
            $q = $db->prepare('SELECT attachment_id FROM transactions WHERE id = ? AND user_id = ?'); $q->execute([$id, $uid]);
            if ($a = $q->fetchColumn()) deleteAttachment((string)$a, $uid);
        }
        $db->prepare("DELETE FROM `$t` WHERE id = ? AND user_id = ?")->execute([$id, $uid]);
        out(['ok' => true]);

    case 'wipe':
        if ($role !== 'owner') fail(403, 'Only the owner can do this.');
        foreach (['transactions', 'card_bills', 'recurring', 'investments', 'ledger', 'accounts', 'goals', 'snapshots'] as $t)
            $db->prepare("DELETE FROM `$t` WHERE user_id = ?")->execute([$uid]);
        $q = $db->prepare('SELECT id FROM attachments WHERE user_id = ?'); $q->execute([$uid]);
        foreach ($q->fetchAll() as $a) deleteAttachment($a['id'], $uid);
        out(['ok' => true]);

    case 'autolog':
        if (!$canWrite) out(['added' => 0]);
        out(['added' => autoLog($db, $uid)]);

    case 'snapshot':
        if ($role !== 'owner') out(['ok' => true]);
        $m = (string)($in['month'] ?? '');
        if (!preg_match('/^\d{4}-\d{2}$/', $m)) fail(422, 'Bad month.');
        $db->prepare('DELETE FROM snapshots WHERE user_id = ? AND month = ?')->execute([$uid, $m]);
        $db->prepare('INSERT INTO snapshots (id, user_id, month, assets, obligations, net_worth, liquid, invested, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
            ->execute([uuid(), $uid, $m, (float)($in['assets'] ?? 0), (float)($in['obligations'] ?? 0), (float)($in['net_worth'] ?? 0), (float)($in['liquid'] ?? 0), (float)($in['invested'] ?? 0), now()]);
        out(['ok' => true]);

    case 'upload': // receipt photo or PDF, up to 5 MB
        if (!$canWrite) fail(403, 'You can view this book but not change it.');
        $f = $_FILES['file'] ?? null;
        if (!$f || $f['error'] !== UPLOAD_ERR_OK) fail(422, 'The file didn’t upload. Try again.');
        if ($f['size'] > 5 * 1024 * 1024) fail(422, 'Use a file under 5 MB.');
        $mime = (new finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']);
        if (!in_array($mime, ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'], true)) fail(422, 'Use a photo (JPG, PNG, WebP, HEIC) or a PDF.');
        $id = uuid();
        $dir = __DIR__ . '/uploads';
        if (!is_dir($dir)) @mkdir($dir, 0700, true);
        if (!move_uploaded_file($f['tmp_name'], "$dir/$id")) fail(500, 'Could not save the file on the server.');
        $name = mb_substr(preg_replace('/[^\w.\- ]+/u', '_', (string)$f['name']), 0, 200) ?: 'receipt';
        $db->prepare('INSERT INTO attachments (id, user_id, filename, mime, size, created_at) VALUES (?,?,?,?,?,?)')->execute([$id, $uid, $name, $mime, (int)$f['size'], now()]);
        out(['id' => $id, 'filename' => $name, 'mime' => $mime]);

    case 'file':
        $id = (string)($_GET['id'] ?? '');
        $q = $db->prepare('SELECT * FROM attachments WHERE id = ? AND user_id = ?'); $q->execute([$id, $uid]);
        $a = $q->fetch();
        $path = __DIR__ . '/uploads/' . preg_replace('/[^a-f0-9-]/', '', $id);
        if (!$a || !is_file($path)) { header('Content-Type: text/plain'); http_response_code(404); echo 'Not found'; exit; }
        header('Content-Type: ' . $a['mime']);
        header('Content-Disposition: inline; filename="' . str_replace('"', '', $a['filename']) . '"');
        header('Content-Length: ' . filesize($path));
        readfile($path);
        exit;

    case 'fx': // live exchange rates, cached for 12 hours
        $base = strtoupper(preg_replace('/[^A-Za-z]/', '', (string)($_GET['base'] ?? 'INR'))) ?: 'INR';
        $dir = __DIR__ . '/uploads'; if (!is_dir($dir)) @mkdir($dir, 0700, true);
        $cache = "$dir/fx-$base.json";
        if (is_file($cache) && filemtime($cache) > time() - 43200) out(json_decode((string)file_get_contents($cache), true));
        $raw = httpGet("https://open.er-api.com/v6/latest/$base");
        $d = $raw ? json_decode($raw, true) : null;
        if (!$d || ($d['result'] ?? '') !== 'success') {
            if (is_file($cache)) out(json_decode((string)file_get_contents($cache), true));
            fail(503, 'Live exchange rates aren’t available right now. Type the rate yourself.');
        }
        $res = ['base' => $base, 'updated' => $d['time_last_update_utc'] ?? now(), 'rates' => $d['rates']];
        file_put_contents($cache, json_encode($res));
        out($res);

    case 'ai_status':
        out(['enabled' => aiKey($CFG) !== '', 'used_today' => aiUsed($db, $me['id']), 'daily_limit' => aiLimit($CFG)]);

    case 'ai_setup': // the site owner switches AI planning on or off; proven by the database password
        $pass = (string)($in['db_password'] ?? ''); $key = trim((string)($in['key'] ?? ''));
        if (empty($CFG['db_pass']) || !hash_equals((string)$CFG['db_pass'], $pass)) { usleep(800000); fail(403, 'That isn’t this site’s database password. Only the site owner can switch AI on.'); }
        if ($key !== '' && !preg_match('/^sk-ant-[A-Za-z0-9_\-]{20,}$/', $key)) fail(422, 'That doesn’t look like an Anthropic API key. It starts with sk-ant-.');
        $new = $CFG; if ($key === '') unset($new['ai_key']); else $new['ai_key'] = $key;
        $php = "<?php\n// Written by Tally Up setup. Keeps your database password and AI key on this server only (not in GitHub).\nreturn " . var_export($new, true) . ";\n";
        if (@file_put_contents($configFile, $php, LOCK_EX) === false) fail(500, 'Could not save api/config.php. In hPanel → File Manager, make sure the api folder can be written to, then try again.');
        @chmod($configFile, 0600);
        if (function_exists('opcache_invalidate')) @opcache_invalidate($configFile, true);
        out(['ok' => true, 'enabled' => $key !== '']);

    case 'ai_plan':
        $key = aiKey($CFG);
        if ($key === '') fail(501, 'AI planning isn’t switched on for this site yet.');
        $kind = (string)($in['kind'] ?? '');
        if (!in_array($kind, ['repay', 'goal'], true)) fail(400, 'Unknown plan.');
        $facts = $in['facts'] ?? null;
        $factsJson = json_encode($facts, JSON_UNESCAPED_UNICODE);
        if (!is_array($facts) || strlen($factsJson) > 24000) fail(422, 'Too much data for one plan.');
        if (aiUsed($db, $me['id']) >= aiLimit($CFG)) fail(429, 'You’ve used today’s AI plans. The built-in plan still works; AI is back tomorrow.');
        $res = aiPlan($CFG, $key, $kind, $factsJson);
        aiCount($db, $me['id']);
        out($res);

    case 'backups':
        if ($role !== 'owner') out([]);
        $files = glob(backupDir($uid) . '/*.tub') ?: []; rsort($files);
        out(array_map(fn($f) => ['date' => basename($f, '.tub'), 'size' => filesize($f)], $files));

    case 'backup_get':
        if ($role !== 'owner') fail(403, 'Only the owner can do this.');
        $json = readBackup($CFG, $uid, (string)($_GET['date'] ?? ''));
        if ($json === null) fail(404, 'That backup could not be opened.');
        echo $json; exit;

    case 'backup_now':
        if ($role !== 'owner') fail(403, 'Only the owner can do this.');
        writeBackup($db, $CFG, $uid);
        out(['ok' => true]);

    case 'server_info':
        out(['cron_command' => '/usr/bin/php ' . __DIR__ . '/cron.php', 'role' => $role]);

    case 'delete_account':
        if ($role !== 'owner') fail(403, 'Only the owner can do this.');
        foreach (array_keys($T) as $t) $db->prepare("DELETE FROM `$t` WHERE user_id = ?")->execute([$me['id']]);
        $db->prepare('DELETE FROM shares WHERE owner_id = ? OR member_email = ?')->execute([$me['id'], $me['email']]);
        $db->prepare('DELETE FROM password_resets WHERE user_id = ?')->execute([$me['id']]);
        $db->prepare('DELETE FROM users WHERE id = ?')->execute([$me['id']]);
        $_SESSION = [];
        session_destroy();
        out(['ok' => true]);
}
fail(404, 'Unknown action.');

// ---------- helpers ----------
function out($data): never { echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION); exit; }
function fail(int $code, string $msg): never { http_response_code($code); header('Content-Type: application/json; charset=utf-8'); echo json_encode(['error' => $msg], JSON_UNESCAPED_UNICODE); exit; }
function cleanEmail($e): string { $e = strtolower(trim((string)$e)); if (!filter_var($e, FILTER_VALIDATE_EMAIL) || strlen($e) > 190) fail(422, 'Enter a valid email address.'); return $e; }
function userById(string $id) { global $db; $q = $db->prepare('SELECT * FROM users WHERE id = ?'); $q->execute([$id]); return $q->fetch(); }
function currentUser() { return empty($_SESSION['uid']) ? null : (userById($_SESSION['uid']) ?: null); }
function publicUser($u): array { return ['id' => $u['id'], 'email' => $u['email'], 'full_name' => $u['full_name'], 'currency' => $u['currency'] ?: 'INR', 'alerts_email' => (bool)($u['alerts_email'] ?? 1)]; }
function table($t): string { global $T; if (!isset($T[$t])) fail(400, 'Unknown table.'); return $t; }
function insertRow(string $t, array $row): void {
    global $db;
    $cols = array_keys($row);
    $db->prepare("INSERT INTO `$t` (" . implode(',', array_map(fn($c) => "`$c`", $cols)) . ') VALUES (' . implode(',', array_fill(0, count($cols), '?')) . ')')->execute(array_values($row));
}
function deleteAttachment(string $id, string $uid): void {
    global $db;
    $db->prepare('DELETE FROM attachments WHERE id = ? AND user_id = ?')->execute([$id, $uid]);
    @unlink(__DIR__ . '/uploads/' . preg_replace('/[^a-f0-9-]/', '', $id));
}
function sendMail(string $to, string $subject, string $body): void {
    global $CFG;
    $from = $CFG['mail_from'] ?? ('no-reply@' . ($_SERVER['HTTP_HOST'] ?? 'localhost'));
    @mail($to, $subject, $body, "From: Tally Up <$from>\r\nContent-Type: text/plain; charset=utf-8");
}
function httpGet(string $url): ?string {
    if (function_exists('curl_init')) {
        $c = curl_init($url); curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 8, CURLOPT_FOLLOWLOCATION => true]);
        $r = curl_exec($c); curl_close($c); return $r === false ? null : (string)$r;
    }
    $r = @file_get_contents($url, false, stream_context_create(['http' => ['timeout' => 8]]));
    return $r === false ? null : $r;
}
// ---------- AI planning (Claude by Anthropic) ----------
function aiKey(array $CFG): string { return (string)($CFG['ai_key'] ?? ''); }
function aiLimit(array $CFG): int { return (int)($CFG['ai_daily_limit'] ?? 25); }
function aiUsed(PDO $db, string $id): int { $q = $db->prepare('SELECT v FROM meta WHERE k = ?'); $q->execute(['ai:' . $id . ':' . today()]); return (int)($q->fetchColumn() ?: 0); }
function aiCount(PDO $db, string $id): void {
    $k = 'ai:' . $id . ':' . today(); $n = aiUsed($db, $id) + 1;
    $db->prepare('DELETE FROM meta WHERE k = ?')->execute([$k]);
    $db->prepare('INSERT INTO meta (k, v) VALUES (?, ?)')->execute([$k, (string)$n]);
    $db->prepare('DELETE FROM meta WHERE k LIKE ? AND k NOT LIKE ?')->execute(['ai:' . $id . ':%', '%:' . today()]);
}
function aiPlan(array $CFG, string $key, string $kind, string $factsJson): array {
    $common = "You are the planning assistant inside Tally Up, a personal finance tracker used in India. Amounts are in Indian rupees. "
        . "Work only from the figures given; never invent accounts, income or debts. Be practical and specific, use the user's own category and account names, "
        . "keep every sentence short and plain, and never promise returns. Reply with a single JSON object and nothing else.";
    if ($kind === 'repay') {
        $task = "Make a plan to repay everything in `debts`. `engine` holds two simulated options. Choose the strategy, the total to pay each month across all debts "
            . "(at least `minimums_total`, and leave enough of `income` for `spending`), and how much of `spare_cash` to use right now (keep at least one month of spending as a cushion). "
            . "Suggest spending categories to trim if it helps. Borrowed money from people has no interest but matters for trust; respect any due dates. "
            . "JSON shape: {\"headline\": string (max 140 chars), \"strategy\": \"avalanche\" or \"snowball\", \"monthly\": number, \"use_cash_now\": number, "
            . "\"steps\": [3 to 6 short action strings, in order], \"cuts\": [{\"category\": string, \"amount\": number (monthly saving), \"why\": string}], \"warnings\": [strings]}";
    } else {
        $task = "Make a complete monthly budget so the user reaches `goal`. `engine` holds a first draft. Set a limit for every category in `spending` "
            . "(protect rent, EMIs, bills, health and education unless clearly excessive), set the monthly amount to save for the goal, and say whether the target date is realistic; "
            . "if not, suggest a realistic date. Keep `reserve_for_debts` untouched. "
            . "JSON shape: {\"headline\": string (max 140 chars), \"monthly_saving\": number, \"date_ok\": boolean, \"suggested_date\": \"YYYY-MM-DD\" or null, "
            . "\"limits\": [{\"category\": string, \"limit\": number, \"reason\": string (max 80 chars)}], \"steps\": [3 to 6 short action strings], \"warnings\": [strings]}";
    }
    $body = json_encode([
        'model' => $CFG['ai_model'] ?? TU_AI_MODEL, 'max_tokens' => 1800,
        'system' => $common,
        'messages' => [['role' => 'user', 'content' => $task . "\n\nFigures:\n" . $factsJson]],
    ], JSON_UNESCAPED_UNICODE);
    $url = $CFG['ai_url'] ?? 'https://api.anthropic.com/v1/messages';
    $headers = ['content-type: application/json', 'x-api-key: ' . $key, 'anthropic-version: 2023-06-01'];
    $raw = null; $code = 0;
    if (function_exists('curl_init')) {
        $c = curl_init($url);
        curl_setopt_array($c, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body, CURLOPT_HTTPHEADER => $headers, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 60, CURLOPT_CONNECTTIMEOUT => 10]);
        $raw = curl_exec($c); $code = (int)curl_getinfo($c, CURLINFO_HTTP_CODE); curl_close($c);
        if ($raw === false) $raw = null;
    } else {
        $ctx = stream_context_create(['http' => ['method' => 'POST', 'header' => implode("\r\n", $headers), 'content' => $body, 'timeout' => 60, 'ignore_errors' => true]]);
        $raw = @file_get_contents($url, false, $ctx);
        if ($raw === false) $raw = null; else $code = (int)preg_replace('/.*\s(\d{3})\s.*/', '$1', $http_response_header[0] ?? 'HTTP/1.1 200 OK');
    }
    if ($raw === null) fail(503, 'Couldn’t reach the AI service. The built-in plan is shown instead.');
    $d = json_decode((string)$raw, true);
    if ($code === 401) fail(502, 'The AI key was refused. The site owner should check it in the planner’s AI settings.');
    if ($code === 429 || $code === 529) fail(503, 'The AI service is busy. Try again in a minute; the built-in plan is shown meanwhile.');
    if ($code >= 400 || !is_array($d)) { error_log('Tally Up AI error ' . $code . ': ' . substr((string)$raw, 0, 300)); fail(502, 'The AI service returned an error (' . $code . '). The built-in plan is shown instead.'); }
    $text = '';
    foreach ($d['content'] ?? [] as $part) if (($part['type'] ?? '') === 'text') $text .= $part['text'];
    $text = trim(preg_replace('/^```(?:json)?|```$/m', '', trim($text)));
    $i = strpos($text, '{'); $j = strrpos($text, '}');
    $plan = ($i !== false && $j !== false) ? json_decode(substr($text, $i, $j - $i + 1), true) : null;
    if (!is_array($plan)) fail(502, 'The AI reply couldn’t be read. The built-in plan is shown instead.');
    return ['plan' => $plan, 'model' => $d['model'] ?? ($CFG['ai_model'] ?? TU_AI_MODEL)];
}
function clean(string $t, $row, bool $isNew): array {
    global $T, $REQUIRED, $ENUMS, $SERVER_ONLY, $db, $uid;
    if (!is_array($row)) fail(400, 'Bad data.');
    $out = [];
    foreach ($T[$t] as $c => $type) {
        if (!array_key_exists($c, $row) || in_array($c, $SERVER_ONLY[$t] ?? [], true)) continue;
        $v = $row[$c];
        if ($v === '' || $v === null) { $out[$c] = $type === 'b' ? 0 : null; continue; }
        switch ($type) {
            case 'n': if (!is_numeric($v)) fail(422, "“$c” must be a number."); $v = round((float)$v, 6); break;
            case 'i': if (!is_numeric($v)) fail(422, "“$c” must be a whole number."); $v = (int)$v; break;
            case 'b': $v = $v ? 1 : 0; break;
            case 'd': $v = substr((string)$v, 0, 10); if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $v)) fail(422, "“$c” must be a date."); break;
            case 'j':
                if (is_string($v)) $v = json_decode($v, true);
                if (!is_array($v)) { $v = null; break; }
                $v = array_values(array_filter(array_map(fn($x) => is_array($x) && !empty($x['category']) && is_numeric($x['amount'] ?? null)
                    ? ['category' => mb_substr((string)$x['category'], 0, 190), 'amount' => round((float)$x['amount'], 2)] : null, array_slice($v, 0, 30))));
                $v = $v ? json_encode($v, JSON_UNESCAPED_UNICODE) : null;
                break;
            case 'a': // an account id must belong to this book
                $q = $db->prepare('SELECT 1 FROM accounts WHERE id = ? AND user_id = ?'); $q->execute([(string)$v, $uid]);
                $v = $q->fetch() ? (string)$v : null; break;
            default: $v = mb_substr(trim((string)$v), 0, $c === 'investment_ids' ? 1000 : 500);
        }
        if (isset($ENUMS["$t.$c"]) && $v !== null && !in_array($v, $ENUMS["$t.$c"], true)) fail(422, "“$v” is not allowed for $c.");
        $out[$c] = $v;
    }
    if ($isNew) foreach ($REQUIRED[$t] as $c) if (!isset($out[$c]) || $out[$c] === null || $out[$c] === '') fail(422, "Fill in $c.");
    return $out;
}

/*
 * First-time setup: runs only while api/config.php does not exist (or the saved password was rejected).
 * The database name and user are fixed, so setup only succeeds with the real password for THIS database.
 */
function firstTimeSetup(string $configFile, bool $reconnect = false): never {
    header('Content-Type: application/json; charset=utf-8');
    if (($_GET['action'] ?? '') !== 'setup') {
        http_response_code(503);
        echo json_encode(['error' => $reconnect ? 'The saved database password no longer works.' : 'Tally Up needs a one-time setup.', 'setup' => true, 'reconnect' => $reconnect]);
        exit;
    }
    $in = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
    $pass = (string)($in['password'] ?? '');
    if ($pass === '') fail(422, 'Enter the database password.');
    $pdo = null; $host = null;
    foreach (TU_HOSTS as $h) {
        try { $pdo = new PDO("mysql:host=$h;dbname=" . TU_DB_NAME . ';charset=utf8mb4', TU_DB_USER, $pass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_TIMEOUT => 5]); $host = $h; break; }
        catch (Throwable $e) { $pdo = null; }
    }
    if (!$pdo) { usleep(800000); fail(401, 'That password didn’t work. Check it in hPanel → Databases (or set a new one with “Change password”) and try again.'); }
    $schema = @file_get_contents(dirname(__DIR__) . '/mysql/schema.sql');
    if ($schema === false) fail(500, 'mysql/schema.sql is missing on the server. Deploy the site again from Git.');
    $schema = preg_replace('/^\s*--.*$/m', '', $schema);
    foreach (array_filter(array_map('trim', explode(';', $schema))) as $stmt) $pdo->exec($stmt);
    $proto = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
    $cfg = ['db_host' => $host, 'db_name' => TU_DB_NAME, 'db_user' => TU_DB_USER, 'db_pass' => $pass,
        'app_url' => $proto . '://' . ($_SERVER['HTTP_HOST'] ?? 'tallyup.sanskar.pro'), 'app_name' => 'Tally Up',
        'mail_from' => 'no-reply@' . preg_replace('/^[^.]+\.(?=[^.]+\.[^.]+$)/', '', $_SERVER['HTTP_HOST'] ?? 'sanskar.pro')];
    $php = "<?php\n// Written by Tally Up setup. Keeps your database password on this server only (not in GitHub).\nreturn " . var_export($cfg, true) . ";\n";
    if (@file_put_contents($configFile, $php, LOCK_EX) === false)
        fail(500, 'Could not save api/config.php. In hPanel → File Manager, make sure the api folder can be written to, then try again.');
    @chmod($configFile, 0600);
    echo json_encode(['ok' => true]);
    exit;
}
