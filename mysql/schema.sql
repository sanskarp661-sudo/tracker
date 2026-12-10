-- TallyUp database for Hostinger MySQL.
-- hPanel > Databases > phpMyAdmin > choose your database > SQL tab > paste this > Go.

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(120),
  currency VARCHAR(3) NOT NULL DEFAULT 'INR',
  created_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS login_attempts (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL,
  attempted_at DATETIME NOT NULL,
  INDEX (email, attempted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS password_resets (
  user_id CHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL PRIMARY KEY,
  expires_at DATETIME NOT NULL,
  INDEX (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS accounts (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  name VARCHAR(500) NOT NULL,
  type VARCHAR(10) NOT NULL,
  opening_balance DECIMAL(14,2) NOT NULL DEFAULT 0,
  credit_limit DECIMAL(14,2) NULL,
  statement_day TINYINT NULL,
  due_day TINYINT NULL,
  limit_group VARCHAR(500) NULL,
  archived TINYINT(1) NOT NULL DEFAULT 0,
  `sort` INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  INDEX (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS categories (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  name VARCHAR(190) NOT NULL,
  kind VARCHAR(10) NOT NULL DEFAULT 'expense',
  `sort` INT NOT NULL DEFAULT 0,
  created_at DATETIME NULL,
  UNIQUE KEY user_cat (user_id, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS transactions (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  `date` DATE NULL,
  description VARCHAR(500) NULL,
  type VARCHAR(20) NOT NULL,
  category VARCHAR(190) NULL,
  from_account_id CHAR(36) NULL,
  to_account_id CHAR(36) NULL,
  amount DECIMAL(14,2) NOT NULL,
  notes VARCHAR(500) NULL,
  created_at DATETIME NOT NULL,
  INDEX (user_id, `date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS card_bills (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  account_id CHAR(36) NULL,
  statement_month DATE NULL,
  statement_amount DECIMAL(14,2) NULL,
  minimum_due DECIMAL(14,2) NULL,
  due_date DATE NULL,
  paid_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  notes VARCHAR(500) NULL,
  created_at DATETIME NOT NULL,
  INDEX (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS recurring (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  name VARCHAR(500) NOT NULL,
  kind VARCHAR(15) NOT NULL DEFAULT 'Subscription',
  account_id CHAR(36) NULL,
  amount DECIMAL(14,2) NOT NULL,
  frequency VARCHAR(15) NOT NULL DEFAULT 'Monthly',
  debit_day TINYINT NULL,
  start_date DATE NULL,
  end_date DATE NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  notes VARCHAR(500) NULL,
  created_at DATETIME NOT NULL,
  INDEX (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS investments (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  name VARCHAR(500) NOT NULL,
  type VARCHAR(30) NOT NULL DEFAULT 'Fixed Deposit',
  platform VARCHAR(500) NULL,
  invested DECIMAL(14,2) NOT NULL DEFAULT 0,
  current_value DECIMAL(14,2) NULL,
  interest_rate DECIMAL(8,5) NULL,
  monthly_sip DECIMAL(14,2) NULL,
  start_date DATE NULL,
  maturity_date DATE NULL,
  notes VARCHAR(500) NULL,
  created_at DATETIME NOT NULL,
  INDEX (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ledger (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  `date` DATE NULL,
  person VARCHAR(190) NOT NULL,
  direction VARCHAR(10) NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  returned DECIMAL(14,2) NOT NULL DEFAULT 0,
  due_date DATE NULL,
  notes VARCHAR(500) NULL,
  created_at DATETIME NOT NULL,
  INDEX (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS budgets (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  category VARCHAR(190) NOT NULL,
  monthly_limit DECIMAL(14,2) NOT NULL DEFAULT 0,
  created_at DATETIME NULL,
  UNIQUE KEY user_budget (user_id, category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
