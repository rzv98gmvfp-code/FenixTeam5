// Conexión a MySQL/MariaDB y creación de tablas.
const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 8,
  charset: 'utf8mb4',
  dateStrings: false,
  timezone: 'Z',
});

const q = async (sql, params = []) => (await pool.query(sql, params))[0];
const one = async (sql, params = []) => (await q(sql, params))[0] || null;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(190) NOT NULL UNIQUE,
    name VARCHAR(80) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('user','admin') NOT NULL DEFAULT 'user',
    avatar VARCHAR(16) NOT NULL DEFAULT '🦊',
    organization VARCHAR(120) NULL,
    pro_until DATETIME NULL,
    trial_until DATETIME NULL,
    pro_source VARCHAR(20) NULL,
    dlocal_subscription_id VARCHAR(64) NULL,
    dlocal_plan_id VARCHAR(64) NULL,
    subscription_active TINYINT NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_login_at DATETIME NULL,
    INDEX (created_at)
  ) CHARACTER SET utf8mb4`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash CHAR(64) PRIMARY KEY,
    user_id INT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,
    INDEX (user_id)
  ) CHARACTER SET utf8mb4`,
  `CREATE TABLE IF NOT EXISTS quizzes (
    id CHAR(36) PRIMARY KEY,
    user_id INT NOT NULL,
    title VARCHAR(120) NOT NULL,
    description VARCHAR(300) NOT NULL DEFAULT '',
    time_limit INT NOT NULL DEFAULT 20,
    questions LONGTEXT NOT NULL,
    is_template TINYINT NOT NULL DEFAULT 0,
    template_tier ENUM('free','pro') NOT NULL DEFAULT 'free',
    template_category VARCHAR(60) NULL,
    source_template_id CHAR(36) NULL,
    plays INT NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX (user_id), INDEX (is_template)
  ) CHARACTER SET utf8mb4`,
  `CREATE TABLE IF NOT EXISTS games (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    quiz_id CHAR(36) NULL,
    title VARCHAR(120) NOT NULL,
    pin VARCHAR(10) NOT NULL,
    players_count INT NOT NULL DEFAULT 0,
    questions_count INT NOT NULL DEFAULT 0,
    winner_name VARCHAR(40) NULL,
    results LONGTEXT NULL,
    started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    finished_at DATETIME NULL,
    INDEX (user_id), INDEX (started_at)
  ) CHARACTER SET utf8mb4`,
  `CREATE TABLE IF NOT EXISTS payments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,
    provider VARCHAR(20) NOT NULL DEFAULT 'dlocalgo',
    provider_payment_id VARCHAR(80) NULL,
    subscription_id VARCHAR(64) NULL,
    execution_id VARCHAR(64) NULL,
    order_id VARCHAR(120) NULL,
    amount DECIMAL(12,2) NOT NULL DEFAULT 0,
    currency VARCHAR(3) NOT NULL DEFAULT 'MXN',
    status VARCHAR(20) NOT NULL,
    payer_email VARCHAR(190) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_exec (provider, execution_id),
    INDEX (user_id), INDEX (created_at)
  ) CHARACTER SET utf8mb4`,
  `CREATE TABLE IF NOT EXISTS activity (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,
    kind VARCHAR(30) NOT NULL,
    detail VARCHAR(255) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX (kind, created_at), INDEX (user_id)
  ) CHARACTER SET utf8mb4`,
  `CREATE TABLE IF NOT EXISTS user_tokens (
    token_hash CHAR(64) PRIMARY KEY,
    user_id INT NOT NULL,
    kind ENUM('verify','reset') NOT NULL,
    expires_at DATETIME NOT NULL,
    used_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX (user_id, kind)
  ) CHARACTER SET utf8mb4`,
  `CREATE TABLE IF NOT EXISTS settings (
    k VARCHAR(60) PRIMARY KEY,
    v TEXT NOT NULL
  ) CHARACTER SET utf8mb4`,
];

// Columnas agregadas después de la primera versión
const COLUMNS = [
  ['users', 'email_verified_at', 'DATETIME NULL'],
];
async function migrate() {
  for (const sql of SCHEMA) await pool.query(sql);
  for (const [table, col, def] of COLUMNS) {
    const exists = await one('SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [table, col]);
    if (!exists) await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${col}\` ${def}`);
  }
}

async function getSettings() {
  const rows = await q('SELECT k, v FROM settings');
  const s = Object.fromEntries(rows.map(r => [r.k, r.v]));
  return {
    pro_price: Number(s.pro_price ?? 100),
    currency: s.currency || 'MXN',
    trial_days: Number(s.trial_days ?? 14),
    dlocal_plan_id: s.dlocal_plan_id || '',
    dlocal_plan_token: s.dlocal_plan_token || '',
    dlocal_subscribe_url: s.dlocal_subscribe_url || '',
    dlocal_plan_env: s.dlocal_plan_env || '',
  };
}
async function setSetting(k, v) {
  await q('INSERT INTO settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [k, String(v)]);
}
async function log(userId, kind, detail = null) {
  try { await q('INSERT INTO activity (user_id, kind, detail) VALUES (?, ?, ?)', [userId, kind, detail ? String(detail).slice(0, 255) : null]); } catch {}
}

module.exports = { pool, q, one, migrate, getSettings, setSetting, log };
