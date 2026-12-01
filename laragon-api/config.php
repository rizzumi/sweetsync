<?php
declare(strict_types=1);

/*
 * SweetSync API configuration.
 *
 * Database credentials and third-party gateway keys live ONLY on the server.
 * The React frontend never sees them.
 * Local Laragon defaults are used unless environment variables are provided
 * (Railway PHP backend env vars: DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASS,
 *  ALLOWED_ORIGINS, FRONTEND_URL, XENDIT_SECRET_KEY [Test Mode xnd_development_...],
 *  XENDIT_WEBHOOK_TOKEN, optional XENDIT_CHANNELS_GCASH / XENDIT_CHANNELS_BANK_TRANSFER /
 *  XENDIT_CHANNELS_CARD).
 */

function env_or(string $key, string $default): string {
    $value = getenv($key);
    return ($value === false || $value === '') ? $default : $value;
}

define('DB_HOST', env_or('DB_HOST', '127.0.0.1'));
define('DB_PORT', env_or('DB_PORT', '3306'));
define('DB_NAME', env_or('DB_NAME', 'sweetsync'));
define('DB_USER', env_or('DB_USER', 'root'));
define('DB_PASS', env_or('DB_PASS', ''));

// Comma-separated list of frontend origins allowed to call the API with cookies.
define('ALLOWED_ORIGINS', array_map('trim', explode(',', env_or(
    'ALLOWED_ORIGINS',
    'http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173'
))));

// Never leak raw PHP/PDO error traces into JSON API responses.
ini_set('display_errors', '0');
ini_set('html_errors', '0');

// All timestamps written by the API use Philippine time.
date_default_timezone_set(env_or('APP_TIMEZONE', 'Asia/Manila'));

function db(): PDO {
    static $pdo = null;
    if ($pdo instanceof PDO) return $pdo;
    $pdo = new PDO(
        'mysql:host=' . DB_HOST . ';port=' . DB_PORT . ';dbname=' . DB_NAME . ';charset=utf8mb4',
        DB_USER,
        DB_PASS,
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]
    );
    // Keep MySQL session time aligned with PHP so CURRENT_TIMESTAMP defaults match.
    $pdo->exec("SET time_zone = '" . (new DateTime())->format('P') . "'");
    return $pdo;
}
