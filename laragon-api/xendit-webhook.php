<?php
declare(strict_types=1);

/*
 * SweetSync Public Xendit Webhook Endpoint (TEST MODE ONLY).
 *
 * Configure this exact URL in Xendit Dashboard (Test Mode) -> Settings -> Webhooks:
 *   https://<your-railway-php-backend>.up.railway.app/xendit-webhook.php
 *
 * Authentication:
 *   Strictly verifies Xendit's `x-callback-token` HTTP header against the
 *   Railway backend environment variable `XENDIT_WEBHOOK_TOKEN` via hash_equals().
 *   Does NOT require browser session cookies.
 */

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/lib/helpers.php';
require_once __DIR__ . '/handlers/audit.php';
require_once __DIR__ . '/handlers/catalog.php';
require_once __DIR__ . '/handlers/sales.php';
require_once __DIR__ . '/handlers/xendit.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');

try {
    handle_xendit_webhook();
} catch (ApiException $e) {
    respond(['success' => false, 'message' => $e->getMessage()], $e->status);
} catch (Throwable $e) {
    error_log('[SweetSync Xendit Webhook] ' . $e->getMessage());
    respond([
        'success' => false,
        'message' => 'A server error occurred while processing the Xendit webhook.',
    ], 500);
}
