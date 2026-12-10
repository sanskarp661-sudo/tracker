<?php
// Copy this file to config.php (same folder) and fill in your Hostinger MySQL details.
// hPanel > Databases > MySQL Databases shows the database name and user.
// config.php is listed in .gitignore, so your password never goes to GitHub.
return [
    'db_host'   => 'localhost',
    'db_name'   => 'u123456789_tallyup',
    'db_user'   => 'u123456789_tallyup',
    'db_pass'   => 'YOUR_DATABASE_PASSWORD',
    'app_url'   => 'https://tallyup.sanskar.pro',   // used in password reset emails
    'app_name'  => 'TallyUp',
    'mail_from' => 'no-reply@sanskar.pro',          // create this mailbox in hPanel > Emails for best delivery
];
