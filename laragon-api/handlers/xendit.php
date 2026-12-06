<?php
declare(strict_types=1);

/*
 * Xendit Payment Sessions API (Hosted Checkout — TEST MODE ONLY).
 *
 * Implements Xendit's current Payment Sessions API:
 *   - POST https://api.xendit.co/sessions (session_type=PAY, mode=PAYMENT_LINK)
 *   - GET  https://api.xendit.co/sessions/{payment_session_id}
 *   - Webhook authentication via `x-callback-token` header (hash_equals)
 *
 * SECURITY & INTEGRITY RULES:
 *   1. TEST MODE ONLY: Only `xnd_development_...` secret keys are permitted.
 *      Any `xnd_production_...` live key is explicitly rejected.
 *   2. Secret keys and webhook tokens live ONLY in PHP backend environment
 *      variables and are never returned to the frontend or logged.
 *   3. Order totals are always calculated strictly on the server from MySQL
 *      `product_variant.price` rows (client prices/totals are ignored).
 *   4. Inventory is NOT deducted when creating a pending Xendit checkout.
 *      Inventory is deducted transactionally (FOR UPDATE) ONLY once Xendit
 *      confirms payment, with full idempotency against duplicate webhooks.
 */

function xendit_table_exists(): bool {
    static $exists = null;
    if (is_bool($exists)) return $exists;
    try {
        $stmt = db()->prepare(
            'SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?'
        );
        $stmt->execute(['xendit_payment_session']);
        $exists = ((int)$stmt->fetchColumn()) > 0;
    } catch (Throwable) {
        $exists = false;
    }
    return $exists;
}

function xendit_secret_key(): string {
    return trim(env_or('XENDIT_SECRET_KEY', ''));
}

function xendit_webhook_token(): string {
    return trim(env_or('XENDIT_WEBHOOK_TOKEN', ''));
}

function xendit_api_base(): string {
    $base = rtrim(trim(env_or('XENDIT_API_BASE', 'https://api.xendit.co')), '/');
    if (!str_starts_with(strtolower($base), 'https://')) {
        return 'https://api.xendit.co';
    }
    return $base;
}

function xendit_is_test_key(string $key): bool {
    return $key !== '' && str_starts_with($key, 'xnd_development_');
}

function xendit_is_live_key(string $key): bool {
    return $key !== '' && str_starts_with($key, 'xnd_production_');
}

/** True only when a valid Test Mode key is set AND the MySQL table exists. */
function xendit_is_configured(): bool {
    return xendit_is_test_key(xendit_secret_key()) && xendit_table_exists();
}

function xendit_require_test_key(): string {
    $key = xendit_secret_key();
    if ($key === '') {
        fail('Xendit Test Mode is not configured on the server (missing XENDIT_SECRET_KEY).', 503);
    }
    if (xendit_is_live_key($key)) {
        fail('Live Xendit keys are blocked. SweetSync only permits Xendit Test Mode (xnd_development_...) keys.', 503);
    }
    if (!xendit_is_test_key($key)) {
        fail('Invalid XENDIT_SECRET_KEY format. Use a Xendit Test Mode secret key starting with xnd_development_.', 503);
    }
    return $key;
}

function xendit_frontend_url(): string {
    $configured = rtrim(trim(env_or('FRONTEND_URL', '')), '/');
    if ($configured !== '' && preg_match('#^https?://#i', $configured)) {
        return $configured;
    }
    foreach (ALLOWED_ORIGINS as $origin) {
        $trimmed = rtrim(trim($origin), '/');
        if ($trimmed !== '' && preg_match('#^https://#i', $trimmed)) {
            return $trimmed;
        }
    }
    foreach (ALLOWED_ORIGINS as $origin) {
        $trimmed = rtrim(trim($origin), '/');
        if ($trimmed !== '' && preg_match('#^https?://#i', $trimmed)) {
            return $trimmed;
        }
    }
    return 'http://localhost:3000';
}

function xendit_session_expiry_minutes(): int {
    $mins = (int)env_or('XENDIT_SESSION_EXPIRY_MINUTES', '30');
    return max(10, min(1440, $mins));
}

/**
 * Resolves candidate Xendit `allowed_payment_channels` lists for a SweetSync
 * payment button (`gcash`, `bank_transfer`, `card`).
 *
 * Returns an ordered array of candidate channel lists to try on POST /sessions
 * before gracefully falling back to omitting `allowed_payment_channels` (which
 * lets the customer pick any enabled PH Test Mode channel on Hosted Checkout).
 *
 * Optional Railway env overrides (comma-separated Xendit channel codes):
 *   - XENDIT_CHANNELS_GCASH         (default: GCASH)
 *   - XENDIT_CHANNELS_BANK_TRANSFER (default tries PH bank/QRPH codes, then direct-debit codes)
 *   - XENDIT_CHANNELS_CARD          (default: CARDS)
 */
function xendit_channel_candidates(?string $preferredMethod): array {
    $parseEnvList = static function (string $envKey): array {
        $raw = trim(env_or($envKey, ''));
        if ($raw === '') return [];
        $items = array_filter(array_map(
            static fn(string $v): string => strtoupper(trim($v)),
            explode(',', $raw)
        ), static fn(string $v): bool => $v !== '');
        return array_values(array_unique($items));
    };

    if ($preferredMethod === 'gcash') {
        $custom = $parseEnvList('XENDIT_CHANNELS_GCASH');
        return [$custom ?: ['GCASH']];
    }

    if ($preferredMethod === 'card') {
        $custom = $parseEnvList('XENDIT_CHANNELS_CARD');
        return [$custom ?: ['CARDS']];
    }

    if ($preferredMethod === 'bank_transfer') {
        $custom = $parseEnvList('XENDIT_CHANNELS_BANK_TRANSFER');
        if ($custom) {
            return [$custom];
        }
        return [
            ['BPI', 'UBP', 'BDO', 'RCBC', 'CHINABANK', 'QRPH'],
            ['BPI_DIRECT_DEBIT', 'UBP_DIRECT_DEBIT', 'QRPH'],
            ['QRPH'],
        ];
    }

    return [];
}

function xendit_session_row(array $r): array {
    return [
        'xendit_session_id' => (int)$r['xendit_session_id'],
        'sale_id' => (int)$r['sale_id'],
        'reference_id' => $r['reference_id'],
        'payment_session_id' => $r['payment_session_id'],
        'payment_request_id' => $r['payment_request_id'],
        'payment_id' => $r['payment_id'],
        'mode' => $r['mode'],
        'session_status' => $r['session_status'],
        'amount' => (float)$r['amount'],
        'currency' => $r['currency'],
        'payment_channel' => $r['payment_channel'],
        'payment_link_url' => $r['payment_link_url'],
        'expires_at' => $r['expires_at'],
        'paid_at' => $r['paid_at'],
        'last_webhook_event' => $r['last_webhook_event'],
        'failure_reason' => $r['failure_reason'],
        'created_at' => $r['created_at'],
        'updated_at' => $r['updated_at'],
    ];
}

/**
 * Fetches the latest Xendit session row per sale_id.
 * Gracefully returns [] if migration 003 has not been executed yet.
 */
function list_latest_xendit_sessions_by_sale(array $saleIds): array {
    if (!$saleIds || !xendit_table_exists()) return [];
    $pdo = db();
    $inClause = placeholders(count($saleIds));
    $stmt = $pdo->prepare(
        "SELECT x.*
         FROM xendit_payment_session x
         INNER JOIN (
             SELECT sale_id, MAX(xendit_session_id) AS latest_id
             FROM xendit_payment_session
             WHERE sale_id IN ($inClause)
             GROUP BY sale_id
         ) latest ON latest.latest_id = x.xendit_session_id"
    );
    $stmt->execute($saleIds);
    $bySale = [];
    foreach ($stmt->fetchAll() as $row) {
        $bySale[(int)$row['sale_id']] = xendit_session_row($row);
    }
    return $bySale;
}

/**
 * Maps a Xendit channel code into SweetSync's existing `payment.payment_method`
 * CHECK constraint (`'cash' | 'gcash' | 'bank_transfer' | 'card' | 'other'`).
 */
function xendit_map_payment_method(?string $channelCode): string {
    $code = strtoupper(trim((string)$channelCode));
    if ($code === '') return 'other';
    if (str_contains($code, 'GCASH')) return 'gcash';
    if (
        str_contains($code, 'CARD') ||
        str_contains($code, 'VISA') ||
        str_contains($code, 'MASTERCARD') ||
        str_contains($code, 'JCB') ||
        str_contains($code, 'AMEX')
    ) {
        return 'card';
    }
    if (
        str_contains($code, 'BPI') ||
        str_contains($code, 'BDO') ||
        str_contains($code, 'UBP') ||
        str_contains($code, 'UNIONBANK') ||
        str_contains($code, 'RCBC') ||
        str_contains($code, 'CHINABANK') ||
        str_contains($code, 'LANDBANK') ||
        str_contains($code, 'METROBANK') ||
        str_contains($code, 'PNB') ||
        str_contains($code, 'INSTAPAY') ||
        str_contains($code, 'PESONET') ||
        str_contains($code, 'QRPH') ||
        str_starts_with($code, 'DD_') ||
        str_contains($code, 'BANK')
    ) {
        return 'bank_transfer';
    }
    return 'other';
}

/**
 * Converts an ISO-8601 timestamp from Xendit (UTC) into local MySQL DATETIME string.
 */
function xendit_iso_to_mysql(?string $iso): ?string {
    $raw = trim((string)$iso);
    if ($raw === '') return null;
    try {
        $dt = new DateTimeImmutable($raw);
        $localTz = new DateTimeZone(date_default_timezone_get());
        return $dt->setTimezone($localTz)->format('Y-m-d H:i:s');
    } catch (Throwable) {
        return null;
    }
}

/**
 * Performs an authenticated HTTP request to Xendit's REST API.
 * Never leaks secret keys in errors or logs.
 */
function xendit_http_request(string $method, string $path, ?array $payload = null): array {
    $secretKey = xendit_require_test_key();
    if (!function_exists('curl_init')) {
        fail('PHP cURL extension is required for Xendit API requests.', 500);
    }

    $url = xendit_api_base() . '/' . ltrim($path, '/');
    $headers = [
        'Authorization: Basic ' . base64_encode($secretKey . ':'),
        'Accept: application/json',
    ];

    $ch = curl_init($url);
    if ($ch === false) {
        fail('Unable to initialize HTTP client for Xendit.', 500);
    }

    $opts = [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CUSTOMREQUEST => strtoupper($method),
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_TIMEOUT => 20,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
    ];

    if ($payload !== null) {
        $json = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($json === false) {
            curl_close($ch);
            fail('Failed to encode Xendit request payload.', 500);
        }
        $headers[] = 'Content-Type: application/json';
        $opts[CURLOPT_POSTFIELDS] = $json;
    }

    $opts[CURLOPT_HTTPHEADER] = $headers;
    curl_setopt_array($ch, $opts);

    $rawBody = curl_exec($ch);
    $curlErr = curl_error($ch);
    $httpStatus = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);

    if ($rawBody === false) {
        error_log('[SweetSync Xendit] cURL transport error on ' . $method . ' ' . $path . ': ' . $curlErr);
        fail('Unable to connect to Xendit right now. Please try again in a moment.', 502);
    }

    $decoded = json_decode($rawBody, true);
    if (!is_array($decoded)) {
        $decoded = [];
    }

    return [
        'status' => $httpStatus,
        'body' => $decoded,
        'raw' => $rawBody,
    ];
}

function xendit_extract_error_message(array $resp, string $fallback): string {
    $body = $resp['body'] ?? [];
    if (isset($body['message']) && is_string($body['message']) && trim($body['message']) !== '') {
        $msg = trim($body['message']);
        if (isset($body['errors']) && is_array($body['errors']) && count($body['errors']) > 0) {
            $first = $body['errors'][0];
            if (is_array($first) && !empty($first['message'])) {
                $msg .= ' (' . trim((string)$first['message']) . ')';
            }
        }
        return mb_substr($msg, 0, 220);
    }
    return $fallback;
}

/**
 * Extracts a normalized payment channel code from a Xendit Session or Payment payload.
 */
function xendit_extract_channel(array $data): ?string {
    $candidates = [
        $data['channel_code'] ?? null,
        $data['payment_channel'] ?? null,
        $data['payment_method']['type'] ?? null,
        $data['payment_method']['ewallet']['channel_code'] ?? null,
        $data['payment_method']['direct_debit']['channel_code'] ?? null,
        $data['payment_method']['qr_code']['channel_code'] ?? null,
        $data['payment_method']['virtual_account']['channel_code'] ?? null,
        $data['payment_method']['over_the_counter']['channel_code'] ?? null,
    ];
    foreach ($candidates as $cand) {
        if (is_string($cand) && trim($cand) !== '') {
            return mb_substr(strtoupper(trim($cand)), 0, 50);
        }
    }
    return null;
}

/**
 * Marks a pending Xendit session as EXPIRED, FAILED, or CANCELED without
 * downgrading an already COMPLETED session and without touching inventory.
 */
function xendit_mark_session_terminal(
    int $xenditSessionId,
    string $nextStatus,
    ?string $eventName,
    ?string $reason,
    ?array $auditActor = null
): void {
    if (!in_array($nextStatus, ['EXPIRED', 'FAILED', 'CANCELED'], true)) {
        return;
    }
    tx(function (PDO $pdo) use ($xenditSessionId, $nextStatus, $eventName, $reason, $auditActor) {
        $stmt = $pdo->prepare('SELECT xendit_session_id, sale_id, reference_id, session_status FROM xendit_payment_session WHERE xendit_session_id = ? FOR UPDATE');
        $stmt->execute([$xenditSessionId]);
        $row = $stmt->fetch();
        if (!$row || $row['session_status'] === 'COMPLETED') {
            return;
        }

        $hasBranch = branch_feature_ready();
        $saleBranchId = null;
        if ($hasBranch) {
            $sStmt = $pdo->prepare('SELECT branch_id FROM sale WHERE sale_id = ? LIMIT 1');
            $sStmt->execute([(int)$row['sale_id']]);
            $saleMeta = $sStmt->fetch();
            if ($saleMeta) {
                $saleBranchId = ($saleMeta['branch_id'] !== null)
                    ? (int)$saleMeta['branch_id']
                    : null;
                if ($saleBranchId === null) {
                    return; // Frozen archived unassigned test sale
                }
            }
        }

        $upd = $pdo->prepare(
            'UPDATE xendit_payment_session
             SET session_status = ?,
                 last_webhook_event = COALESCE(?, last_webhook_event),
                 failure_reason = COALESCE(?, failure_reason)
             WHERE xendit_session_id = ?'
        );
        $upd->execute([
            $nextStatus,
            $eventName !== null ? mb_substr($eventName, 0, 80) : null,
            $reason !== null ? mb_substr($reason, 0, 255) : null,
            $xenditSessionId,
        ]);
        record_audit(
            $auditActor,
            'xendit_' . strtolower($nextStatus),
            'sale',
            (int)$row['sale_id'],
            'Xendit session ' . $row['reference_id'] . ' marked ' . $nextStatus . ($reason ? " ($reason)" : ''),
            $pdo,
            $saleBranchId
        );
    });
}

/**
 * Transactionally verifies amount/currency/reference and finalizes a paid Xendit sale:
 *   - Locks xendit_payment_session and sale rows (FOR UPDATE)
 *   - Enforces currency === 'PHP' and exact centavo amount match
 *   - Guards against duplicate payments and double inventory deductions
 *   - Records payment, deducts inventory once, updates sale_status = 'completed',
 *     marks xendit_payment_session = 'COMPLETED', and writes audit_log
 */
function xendit_finalize_sale(
    int $xenditSessionId,
    array $remoteData,
    string $triggerSource,
    ?string $eventName = null,
    ?array $auditActor = null
): array {
    assert_branch_schema_consistent();
    return tx(function (PDO $pdo) use ($xenditSessionId, $remoteData, $triggerSource, $eventName, $auditActor) {
        $sessStmt = $pdo->prepare('SELECT * FROM xendit_payment_session WHERE xendit_session_id = ? FOR UPDATE');
        $sessStmt->execute([$xenditSessionId]);
        $sessionRow = $sessStmt->fetch();
        if (!$sessionRow) {
            fail('Xendit payment session record not found.', 404);
        }

        $hasBranch = branch_feature_ready();
        $hasSaleTestCol = sale_has_test_data_column();
        $saleSelectCols = 'sale_id, receipt_no, employee_id, sale_status, discount'
            . ($hasBranch ? ', branch_id' : '')
            . ($hasSaleTestCol ? ', is_test_data' : '');

        $saleId = (int)$sessionRow['sale_id'];
        $saleStmt = $pdo->prepare("SELECT $saleSelectCols FROM sale WHERE sale_id = ? FOR UPDATE");
        $saleStmt->execute([$saleId]);
        $sale = $saleStmt->fetch();
        if (!$sale) {
            fail('Associated sale record not found.', 404);
        }

        $saleBranchId = ($hasBranch && isset($sale['branch_id']) && $sale['branch_id'] !== null)
            ? (int)$sale['branch_id']
            : null;
        $saleIsTest = $hasSaleTestCol ? (((int)$sale['is_test_data']) === 1) : true;

        // Check E: Archived unassigned test sales (branch_id = NULL) are permanently frozen
        // and must NEVER receive payments, inventory deductions, or live modifications.
        if ($hasBranch && $saleBranchId === null) {
            return [
                'ignored_archived_test' => true,
                'already_completed' => false,
                'sale_id' => $saleId,
                'session' => xendit_session_row($sessionRow),
            ];
        }

        if ($hasSaleTestCol && !$saleIsTest) {
            fail('Refusing to finalize a live sale with a Xendit Test Mode payment session.', 409);
        }

        // Verify remote reference, currency, and amount strictly against DB
        $remoteRef = trim((string)($remoteData['reference_id'] ?? ''));
        if ($remoteRef !== '' && $remoteRef !== $sessionRow['reference_id']) {
            fail('Xendit reference_id mismatch. Finalization aborted for safety.', 422);
        }

        $remoteCurrency = strtoupper(trim((string)($remoteData['currency'] ?? '')));
        if ($remoteCurrency !== 'PHP') {
            fail("Unexpected Xendit currency '$remoteCurrency'. Expected PHP.", 422);
        }

        $rawRemoteAmount = $remoteData['amount'] ?? $remoteData['request_amount'] ?? null;
        if ($rawRemoteAmount === null || !is_numeric($rawRemoteAmount)) {
            fail('Missing Xendit payment amount in verification payload.', 422);
        }
        $expectedCents = to_cents($sessionRow['amount']);
        $remoteCents = to_cents($rawRemoteAmount);
        if ($remoteCents !== $expectedCents) {
            fail(
                'Xendit payment amount mismatch (expected PHP ' .
                number_format(from_cents($expectedCents), 2) .
                ', received PHP ' .
                number_format(from_cents($remoteCents), 2) . ').',
                422
            );
        }

        // Recompute authoritative sale total from sale_item - discount
        $sumStmt = $pdo->prepare('SELECT COALESCE(SUM(qty * unit_price), 0) FROM sale_item WHERE sale_id = ?');
        $sumStmt->execute([$saleId]);
        $subtotalCents = to_cents($sumStmt->fetchColumn());
        $saleTotalCents = max(0, $subtotalCents - to_cents($sale['discount']));
        if ($saleTotalCents !== $expectedCents) {
            fail('Sale total no longer matches Xendit session amount.', 422);
        }

        $paymentId = isset($remoteData['payment_id']) && is_string($remoteData['payment_id']) && trim($remoteData['payment_id']) !== ''
            ? mb_substr(trim($remoteData['payment_id']), 0, 100)
            : null;
        $paymentRequestId = isset($remoteData['payment_request_id']) && is_string($remoteData['payment_request_id']) && trim($remoteData['payment_request_id']) !== ''
            ? mb_substr(trim($remoteData['payment_request_id']), 0, 100)
            : null;
        $channel = xendit_extract_channel($remoteData);
        $now = now_sql();

        if ($sale['sale_status'] === 'voided') {
            $updVoid = $pdo->prepare(
                'UPDATE xendit_payment_session
                 SET payment_id = COALESCE(?, payment_id),
                     payment_request_id = COALESCE(?, payment_request_id),
                     payment_channel = COALESCE(?, payment_channel),
                     last_webhook_event = COALESCE(?, last_webhook_event),
                     failure_reason = ?
                 WHERE xendit_session_id = ?'
            );
            $updVoid->execute([
                $paymentId,
                $paymentRequestId,
                $channel,
                $eventName !== null ? mb_substr($eventName, 0, 80) : null,
                'Sale was already voided before payment confirmation.',
                $xenditSessionId,
            ]);
            fail('This sale was voided before payment confirmation.', 409);
        }

        // Idempotent path: already completed — update metadata if needed, do NOT duplicate payment/inventory
        if ($sale['sale_status'] === 'completed') {
            $updDone = $pdo->prepare(
                "UPDATE xendit_payment_session
                 SET session_status = 'COMPLETED',
                     payment_id = COALESCE(?, payment_id),
                     payment_request_id = COALESCE(?, payment_request_id),
                     payment_channel = COALESCE(?, payment_channel),
                     paid_at = COALESCE(paid_at, ?),
                     last_webhook_event = COALESCE(?, last_webhook_event),
                     failure_reason = NULL
                 WHERE xendit_session_id = ?"
            );
            $updDone->execute([
                $paymentId,
                $paymentRequestId,
                $channel,
                $now,
                $eventName !== null ? mb_substr($eventName, 0, 80) : null,
                $xenditSessionId,
            ]);

            $freshStmt = $pdo->prepare('SELECT * FROM xendit_payment_session WHERE xendit_session_id = ?');
            $freshStmt->execute([$xenditSessionId]);
            return [
                'already_completed' => true,
                'sale_id' => $saleId,
                'session' => xendit_session_row($freshStmt->fetch()),
            ];
        }

        // 1. Insert payment row only if no payment exists yet for this sale
        $payChk = $pdo->prepare("SELECT COUNT(*) FROM payment WHERE sale_id = ? AND payment_type = 'payment'");
        $payChk->execute([$saleId]);
        if ((int)$payChk->fetchColumn() === 0) {
            $mappedMethod = xendit_map_payment_method($channel);
            if ($channel === null) {
                $requestedMethod = strtolower(trim((string)($remoteData['metadata']['sweetsync_requested_method'] ?? '')));
                if (in_array($requestedMethod, ['gcash', 'bank_transfer', 'card'], true)) {
                    $mappedMethod = $requestedMethod;
                }
            }
            $refParts = ['Xendit Test'];
            if ($channel !== null) {
                $refParts[] = $channel;
            }
            $refIdToken = $paymentId ?? $sessionRow['payment_session_id'] ?? $sessionRow['reference_id'];
            $paymentRef = mb_substr(implode(' · ', $refParts) . ' · ' . $refIdToken, 0, 100);

            $insPay = $pdo->prepare(
                "INSERT INTO payment (sale_id, employee_id, payment_date, payment_method, payment_type, amount, reference_no)
                 VALUES (?, ?, ?, ?, 'payment', ?, ?)"
            );
            $insPay->execute([
                $saleId,
                (int)$sale['employee_id'],
                $now,
                $mappedMethod,
                from_cents($expectedCents),
                $paymentRef,
            ]);
        }

        // 2. Deduct inventory once (matching the sale's exact branch_id and is_test_data flag).
        //    Payment is already captured by Xendit and stock was validated before checkout creation.
        deduct_sale_inventory($pdo, $saleId, (int)$sale['employee_id'], $sale['receipt_no'], true, $saleBranchId, $saleIsTest);

        // 3. Transition sale to completed
        $updSale = $pdo->prepare("UPDATE sale SET sale_status = 'completed' WHERE sale_id = ?");
        $updSale->execute([$saleId]);

        // 4. Mark current Xendit session COMPLETED and close any stale ACTIVE sibling sessions
        $updSess = $pdo->prepare(
            "UPDATE xendit_payment_session
             SET session_status = 'COMPLETED',
                 payment_id = COALESCE(?, payment_id),
                 payment_request_id = COALESCE(?, payment_request_id),
                 payment_channel = COALESCE(?, payment_channel),
                 paid_at = COALESCE(paid_at, ?),
                 last_webhook_event = COALESCE(?, last_webhook_event),
                 failure_reason = NULL
             WHERE xendit_session_id = ?"
        );
        $updSess->execute([
            $paymentId,
            $paymentRequestId,
            $channel,
            $now,
            $eventName !== null ? mb_substr($eventName, 0, 80) : null,
            $xenditSessionId,
        ]);

        $closeSiblings = $pdo->prepare(
            "UPDATE xendit_payment_session
             SET session_status = 'CANCELED',
                 failure_reason = COALESCE(failure_reason, 'Superseded by completed session')
             WHERE sale_id = ? AND xendit_session_id <> ? AND session_status = 'ACTIVE'"
        );
        $closeSiblings->execute([$saleId, $xenditSessionId]);

        $actor = $auditActor ?? [
            'employee_id' => (int)$sale['employee_id'],
            'name' => 'Xendit Webhook',
            'role' => 'system',
        ];
        record_audit(
            $actor,
            'xendit_payment_completed',
            'sale',
            $saleId,
            'Confirmed Xendit Test payment for ' . $sale['receipt_no'] .
            ' (PHP ' . number_format(from_cents($expectedCents), 2) .
            ($channel ? ", $channel" : '') . ", via $triggerSource)",
            $pdo,
            $saleBranchId
        );

        $freshStmt = $pdo->prepare('SELECT * FROM xendit_payment_session WHERE xendit_session_id = ?');
        $freshStmt->execute([$xenditSessionId]);

        return [
            'already_completed' => false,
            'sale_id' => $saleId,
            'session' => xendit_session_row($freshStmt->fetch()),
        ];
    });
}

/**
 * Verifies a Xendit session against Xendit's live GET /sessions/{id} API
 * and reconciles local DB state (COMPLETED / EXPIRED / CANCELED / ACTIVE).
 */
function xendit_sync_session_from_api(array $sessionRow, string $triggerSource, ?array $auditActor = null, ?string $eventName = null): array {
    $paymentSessionId = trim((string)($sessionRow['payment_session_id'] ?? ''));
    if ($paymentSessionId === '') {
        return [
            'session' => xendit_session_row($sessionRow),
            'sale_id' => (int)$sessionRow['sale_id'],
            'remote_status' => $sessionRow['session_status'],
        ];
    }

    $resp = xendit_http_request('GET', '/sessions/' . rawurlencode($paymentSessionId));
    if ($resp['status'] < 200 || $resp['status'] >= 300) {
        fail(xendit_extract_error_message($resp, 'Unable to verify payment status with Xendit.'), 502);
    }

    $remote = $resp['body'];
    $remoteStatus = strtoupper(trim((string)($remote['status'] ?? '')));

    if ($remoteStatus === 'COMPLETED') {
        $finalized = xendit_finalize_sale(
            (int)$sessionRow['xendit_session_id'],
            $remote,
            $triggerSource,
            $eventName,
            $auditActor
        );
        if (!empty($finalized['ignored_archived_test'])) {
            fail('Archived unassigned test transactions are read-only.', 409);
        }
        return [
            'session' => $finalized['session'],
            'sale_id' => $finalized['sale_id'],
            'remote_status' => 'COMPLETED',
            'already_completed' => $finalized['already_completed'],
        ];
    }

    if ($remoteStatus === 'EXPIRED' || $remoteStatus === 'CANCELED') {
        xendit_mark_session_terminal(
            (int)$sessionRow['xendit_session_id'],
            $remoteStatus,
            $eventName,
            $remoteStatus === 'EXPIRED'
                ? 'Xendit checkout session expired before payment was completed.'
                : 'Xendit checkout session was canceled.',
            $auditActor
        );
    }

    $stmt = db()->prepare('SELECT * FROM xendit_payment_session WHERE xendit_session_id = ?');
    $stmt->execute([(int)$sessionRow['xendit_session_id']]);
    $latest = $stmt->fetch() ?: $sessionRow;

    return [
        'session' => xendit_session_row($latest),
        'sale_id' => (int)$latest['sale_id'],
        'remote_status' => $remoteStatus !== '' ? $remoteStatus : $latest['session_status'],
    ];
}

/**
 * Authenticated endpoint: POST /api/proxy?action=xendit_session_create
 * Creates (or retries) a pending walk-in sale and initiates a Xendit Payment
 * Session (Hosted Checkout, mode=PAYMENT_LINK) in Test Mode.
 */
function handle_xendit_session_create(): never {
    $user = requireUser();
    if (!xendit_table_exists()) {
        fail('Xendit database table is not installed yet. Run migrations/003_xendit_payment_sessions.sql on MySQL first.', 503);
    }
    xendit_require_test_key();

    $in = body();
    $retrySaleId = int_value($in['retry_sale_id'] ?? null);
    $clientRequestId = str_field($in, 'client_request_id', 64, false, 'Request token');
    $customerName = str_field($in, 'customer_name', 100, false, 'Customer name');
    $customerEmail = str_field($in, 'customer_email', 120, false, 'Customer email');
    $customerPhone = str_field($in, 'customer_phone', 30, false, 'Customer phone');
    $note = str_field($in, 'reference_no', 100, false, 'Order note');
    $rawPreferred = strtolower(trim((string)($in['preferred_method'] ?? '')));
    $preferredMethod = in_array($rawPreferred, ['gcash', 'bank_transfer', 'card'], true)
        ? $rawPreferred
        : null;
    $allowOverride = !empty($in['allow_override']) && $user['role'] === 'owner';

    if ($customerEmail !== null && !filter_var($customerEmail, FILTER_VALIDATE_EMAIL)) {
        fail('Enter a valid customer email address or leave it blank.');
    }

    assert_branch_schema_consistent();
    $hasBranch = branch_feature_ready();
    $hasSaleTestCol = sale_has_test_data_column();
    $hasMovTestCol = movement_has_test_data_column();
    $viewBranchId = resolve_catalog_view_branch($user, $in);

    // Pre-validate concrete write branch for new orders before any Xendit or DB work
    $requestedWriteBranchId = null;
    if (!$retrySaleId || $retrySaleId <= 0) {
        $requestedWriteBranchId = $hasBranch ? resolve_write_branch_id($user, $in['branch_id'] ?? null) : null;
    }

    // Idempotency check on client_request_id BEFORE creating anything new
    if ($clientRequestId !== null) {
        $dupStmt = db()->prepare('SELECT * FROM xendit_payment_session WHERE client_request_id = ? LIMIT 1');
        $dupStmt->execute([$clientRequestId]);
        $existing = $dupStmt->fetch();
        if ($existing) {
            if ($hasBranch) {
                $existingSaleStmt = db()->prepare('SELECT branch_id FROM sale WHERE sale_id = ? LIMIT 1');
                $existingSaleStmt->execute([(int)$existing['sale_id']]);
                $existingSaleRow = $existingSaleStmt->fetch();
                if ($existingSaleRow) {
                    $existingBranchId = $existingSaleRow['branch_id'] !== null
                        ? (int)$existingSaleRow['branch_id']
                        : null;
                    assert_record_branch_access($user, $existingBranchId);
                    if ($existingBranchId === null) {
                        fail('Archived unassigned test transactions cannot be retried or modified.', 409);
                    }
                    if ($requestedWriteBranchId !== null && $existingBranchId !== $requestedWriteBranchId) {
                        fail('This checkout request token was already used for another branch. Refresh and try again.', 409);
                    }
                }
            }
            if ($existing['session_status'] === 'COMPLETED') {
                fail('This checkout request has already been paid. Check Sales History.', 409);
            }
            if ($existing['session_status'] === 'ACTIVE' && !empty($existing['payment_link_url'])) {
                ok([
                    'reused' => true,
                    'sale_id' => (int)$existing['sale_id'],
                    'session' => xendit_session_row($existing),
                    'payment_link_url' => $existing['payment_link_url'],
                    'sales' => list_sales(300, $viewBranchId, 'live'),
                    'movements' => list_movements(300, $viewBranchId, 'live'),
                ] + catalog_snapshot($viewBranchId, $user['role'] === 'owner'));
            }
        }
    }

    // Phase 1: Validate inventory, calculate authoritative server-side totals, and persist pending sale + session
    try {
        $prepared = tx(function (PDO $pdo) use ($user, $in, $retrySaleId, $clientRequestId, $allowOverride, $hasBranch, $hasSaleTestCol, $hasMovTestCol, $requestedWriteBranchId) {
        $now = now_sql();
        $expiryMins = xendit_session_expiry_minutes();

        if ($retrySaleId && $retrySaleId > 0) {
            $saleCols = 'sale_id, receipt_no, sale_status, discount'
                . ($hasBranch ? ', branch_id' : '')
                . ($hasSaleTestCol ? ', is_test_data' : '');
            $saleStmt = $pdo->prepare("SELECT {$saleCols} FROM sale WHERE sale_id = ? FOR UPDATE");
            $saleStmt->execute([$retrySaleId]);
            $sale = $saleStmt->fetch();
            if (!$sale) fail('Sale not found.', 404);
            $saleBranchId = ($hasBranch && isset($sale['branch_id']) && $sale['branch_id'] !== null)
                ? (int)$sale['branch_id']
                : null;
            if ($hasBranch) {
                assert_record_branch_access($user, $saleBranchId);
                if ($saleBranchId === null) {
                    fail('Archived unassigned test transactions are read-only and cannot be retried.', 409);
                }
                if (isset($in['branch_id']) && $in['branch_id'] !== '' && $in['branch_id'] !== 'all' && (int)$in['branch_id'] !== $saleBranchId) {
                    fail('Selected branch does not match this pending sale branch.', 422);
                }
            }
            if ($hasSaleTestCol && (int)$sale['is_test_data'] !== 1) {
                fail('Xendit Test Mode cannot be attached to a genuine live sale. Complete live draft sales using standard payment methods.', 409);
            }
            if ($sale['sale_status'] === 'completed') {
                fail('This sale is already completed and paid.', 409);
            }
            if ($sale['sale_status'] === 'voided') {
                fail('Cannot pay a voided sale.', 422);
            }

            // Ensure no completed Xendit session already exists for this sale
            $doneChk = $pdo->prepare("SELECT COUNT(*) FROM xendit_payment_session WHERE sale_id = ? AND session_status = 'COMPLETED'");
            $doneChk->execute([$retrySaleId]);
            if ((int)$doneChk->fetchColumn() > 0) {
                fail('This sale already has a completed Xendit payment. Click Verify Payment to sync.', 409);
            }

            // Load items and validate stock before creating a retry session
            $itemsStmt = $pdo->prepare(
                'SELECT si.variant_id, si.qty, si.unit_price, p.product_name, pv.variant_name
                 FROM sale_item si
                 JOIN product_variant pv ON pv.variant_id = si.variant_id
                 JOIN product p ON p.product_id = pv.product_id
                 WHERE si.sale_id = ?
                 ORDER BY si.variant_id ASC'
            );
            $itemsStmt->execute([$retrySaleId]);
            $saleItems = $itemsStmt->fetchAll();
            if (!$saleItems) {
                fail('Cannot create Xendit checkout for a sale with no items.');
            }

            $stockSql = 'SELECT COALESCE(SUM(qty_change), 0) FROM inventory_movement WHERE variant_id = ?';
            if ($hasBranch && $saleBranchId !== null) {
                $stockSql .= ' AND branch_id = ?';
            }
            if ($hasMovTestCol) {
                $stockSql .= ' AND is_test_data = 0';
            }
            $chkStock = $pdo->prepare($stockSql);
            $subtotalCents = 0;
            $itemCount = 0;
            $itemLabels = [];
            foreach ($saleItems as $it) {
                $variantId = (int)$it['variant_id'];
                $qty = (int)$it['qty'];
                if (!$allowOverride) {
                    $chkParams = ($hasBranch && $saleBranchId !== null) ? [$variantId, $saleBranchId] : [$variantId];
                    $chkStock->execute($chkParams);
                    $stock = (int)$chkStock->fetchColumn();
                    if ($stock < $qty) {
                        fail("Insufficient stock for {$it['product_name']} ({$it['variant_name']}): $stock on hand, $qty needed.");
                    }
                }
                $subtotalCents += $qty * to_cents($it['unit_price']);
                $itemCount += $qty;
                $itemLabels[] = "{$qty}x {$it['product_name']}";
            }

            $totalCents = max(0, $subtotalCents - to_cents($sale['discount']));
            if ($totalCents <= 0) {
                fail('Xendit checkout requires a total amount greater than PHP 0.00.');
            }

            // Close any previous ACTIVE sessions for this sale so only the fresh retry is active
            $cancelPrev = $pdo->prepare(
                "UPDATE xendit_payment_session
                 SET session_status = 'CANCELED',
                     failure_reason = COALESCE(failure_reason, 'Replaced by a new Xendit checkout attempt')
                 WHERE sale_id = ? AND session_status = 'ACTIVE'"
            );
            $cancelPrev->execute([$retrySaleId]);

            $receiptNo = $sale['receipt_no'];
            $referenceId = sprintf(
                'SS-%s-%s-%s',
                preg_replace('/[^A-Z0-9]/', '', strtoupper($receiptNo)),
                date('YmdHis'),
                bin2hex(random_bytes(3))
            );
            $totalDue = from_cents($totalCents);

            $insSess = $pdo->prepare(
                "INSERT INTO xendit_payment_session
                 (sale_id, reference_id, client_request_id, mode, session_status, amount, currency, created_at, updated_at)
                 VALUES (?, ?, ?, 'PAYMENT_LINK', 'ACTIVE', ?, 'PHP', ?, ?)"
            );
            $insSess->execute([$retrySaleId, $referenceId, $clientRequestId, $totalDue, $now, $now]);
            $xenditSessionId = (int)$pdo->lastInsertId();

            return [
                'sale_id' => $retrySaleId,
                'branch_id' => $saleBranchId,
                'receipt_no' => $receiptNo,
                'xendit_session_id' => $xenditSessionId,
                'reference_id' => $referenceId,
                'amount' => $totalDue,
                'item_count' => $itemCount,
                'summary' => implode(', ', array_slice($itemLabels, 0, 3)) . (count($itemLabels) > 3 ? ' +' . (count($itemLabels) - 3) . ' more' : ''),
                'expiry_minutes' => $expiryMins,
            ];
        }

        // New order checkout flow
        $rawItems = $in['items'] ?? null;
        if (!is_array($rawItems) || count($rawItems) === 0) {
            fail('Add at least one item before starting Xendit checkout.');
        }

        $discount = round(max(0.0, (float)($in['discount'] ?? 0)), 2);

        $getVar = $pdo->prepare(
            'SELECT pv.variant_id, pv.price, pv.is_active, pv.variant_name, p.product_name
             FROM product_variant pv
             JOIN product p ON p.product_id = pv.product_id
             WHERE pv.variant_id = ?
             LIMIT 1'
        );
        $stockSql = 'SELECT COALESCE(SUM(qty_change), 0) FROM inventory_movement WHERE variant_id = ?';
        if ($hasBranch && $requestedWriteBranchId !== null) {
            $stockSql .= ' AND branch_id = ?';
        }
        if ($hasMovTestCol) {
            $stockSql .= ' AND is_test_data = 0';
        }
        $chkStock = $pdo->prepare($stockSql);

        $validatedItems = [];
        $seenVariants = [];
        $subtotalCents = 0;
        $itemCount = 0;
        $itemLabels = [];

        foreach ($rawItems as $line) {
            if (!is_array($line)) fail('Invalid sale line item.');
            $variantId = int_value($line['variant_id'] ?? null);
            $qty = int_value($line['qty'] ?? null);
            if (!$variantId || !$qty || $qty < 1) {
                fail('Each item must have a valid variant and quantity.');
            }
            if (isset($seenVariants[$variantId])) {
                fail('Duplicate product variant in sale items.');
            }
            $seenVariants[$variantId] = true;

            $getVar->execute([$variantId]);
            $v = $getVar->fetch();
            if (!$v || !(int)$v['is_active'] || $v['price'] === null) {
                fail("Product variant #$variantId is inactive or has no selling price.");
            }

            if (!$allowOverride) {
                $chkParams = ($hasBranch && $requestedWriteBranchId !== null) ? [$variantId, $requestedWriteBranchId] : [$variantId];
                $chkStock->execute($chkParams);
                $stock = (int)$chkStock->fetchColumn();
                if ($stock < $qty) {
                    fail("Insufficient stock for {$v['product_name']} ({$v['variant_name']}): $stock on hand, $qty needed.");
                }
            }

            // STRICT SERVER-SIDE PRICING: Always use MySQL product_variant.price (ignore client prices)
            $authoritativePrice = round((float)$v['price'], 2);
            if ($authoritativePrice <= 0) {
                fail("Product variant #{$variantId} has an invalid price.");
            }

            $validatedItems[] = [
                'variant_id' => $variantId,
                'qty' => $qty,
                'unit_price' => $authoritativePrice,
            ];
            $subtotalCents += $qty * to_cents($authoritativePrice);
            $itemCount += $qty;
            $itemLabels[] = "{$qty}x {$v['product_name']}";
        }

        if (to_cents($discount) > $subtotalCents) {
            fail('Discount cannot exceed the sale subtotal.');
        }

        $totalCents = max(0, $subtotalCents - to_cents($discount));
        if ($totalCents <= 0) {
            fail('Xendit checkout requires a total amount greater than PHP 0.00.');
        }
        $totalDue = from_cents($totalCents);

        $receiptNo = next_receipt_no($pdo);
        // Xendit Test Mode demos must ALWAYS be marked is_test_data = 1 so they never inflate live reports
        if ($hasBranch && $hasSaleTestCol) {
            $insSale = $pdo->prepare(
                "INSERT INTO sale (receipt_no, sale_date, vendor_id, employee_id, branch_id, sale_status, discount, is_test_data)
                 VALUES (?, ?, NULL, ?, ?, 'draft', ?, 1)"
            );
            $insSale->execute([$receiptNo, $now, $user['employee_id'], $requestedWriteBranchId, $discount]);
        } elseif ($hasBranch) {
            $insSale = $pdo->prepare(
                "INSERT INTO sale (receipt_no, sale_date, vendor_id, employee_id, branch_id, sale_status, discount)
                 VALUES (?, ?, NULL, ?, ?, 'draft', ?)"
            );
            $insSale->execute([$receiptNo, $now, $user['employee_id'], $requestedWriteBranchId, $discount]);
        } elseif ($hasSaleTestCol) {
            $insSale = $pdo->prepare(
                "INSERT INTO sale (receipt_no, sale_date, vendor_id, employee_id, sale_status, discount, is_test_data)
                 VALUES (?, ?, NULL, ?, 'draft', ?, 1)"
            );
            $insSale->execute([$receiptNo, $now, $user['employee_id'], $discount]);
        } else {
            $insSale = $pdo->prepare(
                "INSERT INTO sale (receipt_no, sale_date, vendor_id, employee_id, sale_status, discount)
                 VALUES (?, ?, NULL, ?, 'draft', ?)"
            );
            $insSale->execute([$receiptNo, $now, $user['employee_id'], $discount]);
        }
        $saleId = (int)$pdo->lastInsertId();

        $insItem = $pdo->prepare(
            'INSERT INTO sale_item (sale_id, variant_id, qty, unit_price) VALUES (?, ?, ?, ?)'
        );
        foreach ($validatedItems as $vi) {
            $insItem->execute([$saleId, $vi['variant_id'], $vi['qty'], $vi['unit_price']]);
        }

        $referenceId = sprintf(
            'SS-%s-%s-%s',
            preg_replace('/[^A-Z0-9]/', '', strtoupper($receiptNo)),
            date('YmdHis'),
            bin2hex(random_bytes(3))
        );

        $insSess = $pdo->prepare(
            "INSERT INTO xendit_payment_session
             (sale_id, reference_id, client_request_id, mode, session_status, amount, currency, created_at, updated_at)
             VALUES (?, ?, ?, 'PAYMENT_LINK', 'ACTIVE', ?, 'PHP', ?, ?)"
        );
        $insSess->execute([$saleId, $referenceId, $clientRequestId, $totalDue, $now, $now]);
        $xenditSessionId = (int)$pdo->lastInsertId();

        return [
            'sale_id' => $saleId,
            'branch_id' => $requestedWriteBranchId,
            'receipt_no' => $receiptNo,
            'xendit_session_id' => $xenditSessionId,
            'reference_id' => $referenceId,
            'amount' => $totalDue,
            'item_count' => $itemCount,
            'summary' => implode(', ', array_slice($itemLabels, 0, 3)) . (count($itemLabels) > 3 ? ' +' . (count($itemLabels) - 3) . ' more' : ''),
            'expiry_minutes' => $expiryMins,
        ];
        });
    } catch (PDOException $e) {
        if (is_duplicate($e)) {
            if (str_contains($e->getMessage(), 'uq_sale_receipt_no')) {
                fail('Receipt number conflict from a simultaneous checkout. Please try again.', 409);
            }
            fail('This Xendit checkout request was already submitted. Check Sales History before retrying.', 409);
        }
        throw $e;
    }

    // Phase 2: Call Xendit POST /sessions outside DB transaction
    $frontendUrl = xendit_frontend_url();
    $queryBase = 'sale_id=' . $prepared['sale_id'] . '&ref=' . rawurlencode($prepared['reference_id']);
    $successReturnUrl = $frontendUrl . '/sale/new?xendit_status=success&' . $queryBase;
    $cancelReturnUrl = $frontendUrl . '/sale/new?xendit_status=cancelled&' . $queryBase;

    $expiresUtc = (new DateTimeImmutable('now', new DateTimeZone('UTC')))
        ->modify('+' . $prepared['expiry_minutes'] . ' minutes')
        ->format('Y-m-d\TH:i:s\Z');

    $givenNames = 'Walk-in';
    $surname = 'Customer';
    if ($customerName !== null) {
        $parts = preg_split('/\s+/', trim($customerName)) ?: [];
        if (count($parts) >= 2) {
            $surname = array_pop($parts);
            $givenNames = implode(' ', $parts);
        } elseif (count($parts) === 1 && $parts[0] !== '') {
            $givenNames = $parts[0];
            $surname = 'Customer';
        }
    }

    $customerObj = [
        'reference_id' => 'sweetsync-sale-' . $prepared['sale_id'],
        'type' => 'INDIVIDUAL',
        'email' => $customerEmail ?? 'walkin@ayingspastillas.ph',
        'individual_detail' => [
            'given_names' => mb_substr($givenNames, 0, 50),
            'surname' => mb_substr($surname, 0, 50),
        ],
    ];
    if ($customerPhone !== null) {
        $cleanPhone = preg_replace('/[^\d+]/', '', $customerPhone);
        if ($cleanPhone !== null && strlen($cleanPhone) >= 7) {
            $customerObj['mobile_number'] = $cleanPhone;
        }
    }

    $description = "Aying's Homemade Pastillas · {$prepared['receipt_no']} · {$prepared['summary']}";
    if ($note !== null) {
        $description .= " ({$note})";
    }

    $xenditPayload = [
        'reference_id' => $prepared['reference_id'],
        'session_type' => 'PAY',
        'mode' => 'PAYMENT_LINK',
        'amount' => $prepared['amount'],
        'currency' => 'PHP',
        'country' => 'PH',
        'description' => mb_substr($description, 0, 250),
        'expires_at' => $expiresUtc,
        'success_return_url' => $successReturnUrl,
        'cancel_return_url' => $cancelReturnUrl,
        'customer' => $customerObj,
        'metadata' => [
            'sweetsync_sale_id' => (string)$prepared['sale_id'],
            'sweetsync_receipt_no' => $prepared['receipt_no'],
            'sweetsync_reference_id' => $prepared['reference_id'],
            'sweetsync_branch_id' => $prepared['branch_id'] !== null ? (string)$prepared['branch_id'] : '',
            'sweetsync_is_test_data' => '1',
            'sweetsync_requested_method' => $preferredMethod ?? 'any',
            'environment' => 'test_mode',
        ],
    ];

    // Try pre-filtering Xendit Hosted Checkout to the selected SweetSync payment method
    // via `allowed_payment_channels`. If the account does not have those specific channel
    // codes activated in Test Mode (HTTP 400/422), automatically fall back to omitting
    // `allowed_payment_channels` so the customer can choose any enabled PH channel.
    $channelCandidates = xendit_channel_candidates($preferredMethod);
    $appliedChannels = null;
    $channelFallback = false;
    $channelFallbackReason = null;
    $resp = null;

    try {
        foreach ($channelCandidates as $candidateChannels) {
            $candidatePayload = $xenditPayload;
            $candidatePayload['allowed_payment_channels'] = $candidateChannels;
            $attempt = xendit_http_request('POST', '/sessions', $candidatePayload);
            if ($attempt['status'] >= 200 && $attempt['status'] < 300) {
                $resp = $attempt;
                $appliedChannels = $candidateChannels;
                break;
            }
            if ($attempt['status'] === 400 || $attempt['status'] === 422) {
                $channelFallbackReason = xendit_extract_error_message(
                    $attempt,
                    'Requested payment channel filter is not active on this Xendit Test Mode account.'
                );
                error_log(
                    '[SweetSync Xendit] Channel-filtered POST /sessions (' .
                    implode(',', $candidateChannels) .
                    ') returned HTTP ' . $attempt['status'] . ': ' . $channelFallbackReason
                );
                continue;
            }
            // Non-validation error (auth 401/403, server 5xx, etc.): stop immediately
            $resp = $attempt;
            break;
        }

        if ($resp === null) {
            if (count($channelCandidates) > 0) {
                $channelFallback = true;
            }
            $resp = xendit_http_request('POST', '/sessions', $xenditPayload);
        }
    } catch (Throwable $e) {
        xendit_mark_session_terminal(
            $prepared['xendit_session_id'],
            'FAILED',
            null,
            $e->getMessage(),
            $user
        );
        throw $e;
    }

    if ($resp['status'] < 200 || $resp['status'] >= 300) {
        $errMsg = xendit_extract_error_message($resp, 'Xendit rejected the Payment Session request.');
        error_log('[SweetSync Xendit] POST /sessions failed (HTTP ' . $resp['status'] . '): ' . $errMsg);
        xendit_mark_session_terminal(
            $prepared['xendit_session_id'],
            'FAILED',
            null,
            $errMsg,
            $user
        );
        fail('Xendit checkout could not be started: ' . $errMsg, 502);
    }

    $remote = $resp['body'];
    $paymentSessionId = trim((string)($remote['payment_session_id'] ?? ''));
    $paymentLinkUrl = trim((string)($remote['payment_link_url'] ?? ''));
    if ($paymentSessionId === '' || $paymentLinkUrl === '') {
        xendit_mark_session_terminal(
            $prepared['xendit_session_id'],
            'FAILED',
            null,
            'Xendit response was missing payment_session_id or payment_link_url.',
            $user
        );
        fail('Xendit did not return a hosted checkout URL. Please try again.', 502);
    }

    $rawExpires = isset($remote['expires_at']) && is_string($remote['expires_at'])
        ? $remote['expires_at']
        : $expiresUtc;
    $expiresMysql = xendit_iso_to_mysql($rawExpires);

    // Phase 3: Persist returned payment_session_id and payment_link_url
    $upd = db()->prepare(
        'UPDATE xendit_payment_session
         SET payment_session_id = ?,
             payment_link_url = ?,
             expires_at = ?
         WHERE xendit_session_id = ?'
    );
    $upd->execute([
        mb_substr($paymentSessionId, 0, 100),
        mb_substr($paymentLinkUrl, 0, 500),
        $expiresMysql,
        $prepared['xendit_session_id'],
    ]);

    record_audit(
        $user,
        'xendit_session_create',
        'sale',
        $prepared['sale_id'],
        'Created Xendit Test checkout for ' . $prepared['receipt_no'] .
        ' (PHP ' . number_format($prepared['amount'], 2) .
        ($preferredMethod ? ", method=$preferredMethod" : '') .
        ($appliedChannels ? ', channels=' . implode('/', $appliedChannels) : ', channels=all-enabled') .
        ', ' . $prepared['reference_id'] . ')',
        null,
        $prepared['branch_id'] ?? null
    );

    $freshStmt = db()->prepare('SELECT * FROM xendit_payment_session WHERE xendit_session_id = ?');
    $freshStmt->execute([$prepared['xendit_session_id']]);
    $sessionData = xendit_session_row($freshStmt->fetch());

    $refreshBranchId = resolve_catalog_view_branch($user, $in);
    ok([
        'sale_id' => $prepared['sale_id'],
        'branch_id' => $prepared['branch_id'] ?? null,
        'receipt_no' => $prepared['receipt_no'],
        'session' => $sessionData,
        'payment_link_url' => $paymentLinkUrl,
        'preferred_method' => $preferredMethod,
        'allowed_payment_channels' => $appliedChannels,
        'channel_fallback' => $channelFallback,
        'channel_fallback_reason' => $channelFallback ? $channelFallbackReason : null,
        'sales' => list_sales(300, $refreshBranchId, 'live'),
        'movements' => list_movements(300, $refreshBranchId, 'live'),
    ] + catalog_snapshot($refreshBranchId, $user['role'] === 'owner'), 201);
}

/**
 * Authenticated endpoint: POST /api/proxy?action=xendit_session_verify
 * Polls/verifies a Xendit session directly against Xendit's GET /sessions/{id}
 * API and reconciles local DB state (safe to call on return URL or manually).
 */
function handle_xendit_session_verify(): never {
    $user = requireUser();
    if (!xendit_table_exists()) {
        fail('Xendit database table is not installed yet.', 503);
    }
    assert_branch_schema_consistent();
    xendit_require_test_key();

    $in = body();
    $viewBranchId = resolve_catalog_view_branch($user, $in);
    $saleId = int_value($in['sale_id'] ?? null);
    $referenceId = str_field($in, 'reference_id', 100, false, 'Reference ID');

    $pdo = db();
    $sessionRow = null;
    if ($referenceId !== null) {
        $stmt = $pdo->prepare('SELECT * FROM xendit_payment_session WHERE reference_id = ? LIMIT 1');
        $stmt->execute([$referenceId]);
        $sessionRow = $stmt->fetch() ?: null;
    }
    if (!$sessionRow && $saleId && $saleId > 0) {
        $stmt = $pdo->prepare('SELECT * FROM xendit_payment_session WHERE sale_id = ? ORDER BY xendit_session_id DESC LIMIT 1');
        $stmt->execute([$saleId]);
        $sessionRow = $stmt->fetch() ?: null;
    }

    if (!$sessionRow) {
        fail('No Xendit payment session found for this sale.', 404);
    }

    $hasBranch = branch_feature_ready();
    $hasSaleTestCol = sale_has_test_data_column();
    $saleCols = 'sale_status'
        . ($hasBranch ? ', branch_id' : '')
        . ($hasSaleTestCol ? ', is_test_data' : '');
    $saleChk = $pdo->prepare("SELECT {$saleCols} FROM sale WHERE sale_id = ? LIMIT 1");
    $saleChk->execute([(int)$sessionRow['sale_id']]);
    $saleInfo = $saleChk->fetch();
    if (!$saleInfo) {
        fail('Sale not found for this Xendit payment session.', 404);
    }

    if ($hasBranch) {
        $saleBranchId = $saleInfo['branch_id'] !== null ? (int)$saleInfo['branch_id'] : null;
        assert_record_branch_access($user, $saleBranchId);
        if ($saleBranchId === null) {
            fail('Archived unassigned test transactions are read-only and cannot be verified or modified.', 409);
        }
    }
    if ($hasSaleTestCol && (int)$saleInfo['is_test_data'] !== 1) {
        fail('Live sales cannot be verified against a Xendit Test Mode session.', 409);
    }

    $saleStatus = (string)$saleInfo['sale_status'];

    if ($sessionRow['session_status'] === 'COMPLETED' && $saleStatus === 'completed') {
        $sales = list_sales(300, $viewBranchId, 'live');
        $matchedSale = find_sale_by_id((int)$sessionRow['sale_id']);
        ok([
            'sale_id' => (int)$sessionRow['sale_id'],
            'session' => xendit_session_row($sessionRow),
            'sale' => $matchedSale,
            'sales' => $sales,
            'movements' => list_movements(300, $viewBranchId, 'live'),
        ] + catalog_snapshot($viewBranchId, $user['role'] === 'owner'));
    }

    $synced = xendit_sync_session_from_api($sessionRow, 'return_verify', $user);
    $sales = list_sales(300, $viewBranchId, 'live');
    $matchedSale = find_sale_by_id($synced['sale_id']);

    ok([
        'sale_id' => $synced['sale_id'],
        'session' => $synced['session'],
        'sale' => $matchedSale,
        'sales' => $sales,
        'movements' => list_movements(300, $viewBranchId, 'live'),
    ] + catalog_snapshot($viewBranchId, $user['role'] === 'owner'));
}

/**
 * Reads the Xendit `x-callback-token` header case-insensitively across Apache/FPM/CGI.
 */
function xendit_read_callback_token(): string {
    if (!empty($_SERVER['HTTP_X_CALLBACK_TOKEN'])) {
        return trim((string)$_SERVER['HTTP_X_CALLBACK_TOKEN']);
    }
    if (function_exists('getallheaders')) {
        $headers = getallheaders();
        if (is_array($headers)) {
            foreach ($headers as $k => $v) {
                if (strtolower((string)$k) === 'x-callback-token') {
                    return trim((string)$v);
                }
            }
        }
    }
    return '';
}

/**
 * Public webhook endpoint authenticated strictly via Xendit `x-callback-token`.
 * Handles:
 *   - payment_session.completed
 *   - payment_session.expired
 *   - payment.capture / payment.succeeded
 *   - payment.failure / payment_request.failure
 */
function handle_xendit_webhook(): never {
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
        fail('Method not allowed.', 405);
    }

    $expectedToken = xendit_webhook_token();
    if ($expectedToken === '') {
        error_log('[SweetSync Xendit Webhook] XENDIT_WEBHOOK_TOKEN is not configured.');
        fail('Xendit webhook verification token is not configured on the server.', 503);
    }

    $receivedToken = xendit_read_callback_token();
    if ($receivedToken === '' || !hash_equals($expectedToken, $receivedToken)) {
        fail('Invalid or missing Xendit callback token.', 401);
    }

    // Enforce Test Mode key check before touching DB
    xendit_require_test_key();

    if (!xendit_table_exists()) {
        fail('Xendit database table is not installed yet.', 503);
    }
    assert_branch_schema_consistent();

    $rawBody = file_get_contents('php://input') ?: '';
    $payload = json_decode($rawBody, true);
    if (!is_array($payload)) {
        fail('Invalid JSON webhook payload.', 400);
    }

    $event = strtolower(trim((string)($payload['event'] ?? '')));
    $data = isset($payload['data']) && is_array($payload['data']) ? $payload['data'] : $payload;

    // Extract lookup keys safely across both Payment Session and Payment webhook shapes
    $paymentSessionId = trim((string)($data['payment_session_id'] ?? ($data['metadata']['payment_session_id'] ?? '')));
    $referenceId = trim((string)($data['reference_id'] ?? ($data['metadata']['sweetsync_reference_id'] ?? '')));
    $paymentRequestId = trim((string)($data['payment_request_id'] ?? ''));

    $pdo = db();
    $sessionRow = null;
    if ($paymentSessionId !== '') {
        $stmt = $pdo->prepare('SELECT * FROM xendit_payment_session WHERE payment_session_id = ? LIMIT 1');
        $stmt->execute([$paymentSessionId]);
        $sessionRow = $stmt->fetch() ?: null;
    }
    if (!$sessionRow && $referenceId !== '') {
        $stmt = $pdo->prepare('SELECT * FROM xendit_payment_session WHERE reference_id = ? LIMIT 1');
        $stmt->execute([$referenceId]);
        $sessionRow = $stmt->fetch() ?: null;
    }
    if (!$sessionRow && $paymentRequestId !== '') {
        $stmt = $pdo->prepare('SELECT * FROM xendit_payment_session WHERE payment_request_id = ? LIMIT 1');
        $stmt->execute([$paymentRequestId]);
        $sessionRow = $stmt->fetch() ?: null;
    }

    // Return 200 OK for Xendit Dashboard "Test and save" pings or unrelated test events
    if (!$sessionRow) {
        ok([
            'received' => true,
            'ignored' => true,
            'event' => $event !== '' ? $event : 'unknown',
            'message' => 'Webhook authenticated; no matching SweetSync session found.',
        ]);
    }

    $xenditSessionId = (int)$sessionRow['xendit_session_id'];

    // Check E: Freeze unassigned archived test sales and ignore live sales in Test Mode webhooks
    if (branch_feature_ready()) {
        $hasSaleTestCol = sale_has_test_data_column();
        $cols = 'branch_id' . ($hasSaleTestCol ? ', is_test_data' : '');
        $saleBrStmt = $pdo->prepare("SELECT {$cols} FROM sale WHERE sale_id = ? LIMIT 1");
        $saleBrStmt->execute([(int)$sessionRow['sale_id']]);
        $saleBrRow = $saleBrStmt->fetch();
        if (!$saleBrRow || $saleBrRow['branch_id'] === null) {
            ok([
                'received' => true,
                'ignored' => true,
                'sale_id' => (int)$sessionRow['sale_id'],
                'message' => 'Archived unassigned test transaction is frozen and untouched.',
            ]);
        }
        if ($hasSaleTestCol && (int)$saleBrRow['is_test_data'] !== 1) {
            ok([
                'received' => true,
                'ignored' => true,
                'sale_id' => (int)$sessionRow['sale_id'],
                'message' => 'Live sale ignored by Xendit Test Mode webhook.',
            ]);
        }
    }

    // Store payment_id / payment_request_id / payment_channel immediately if present on any event
    $incomingPaymentId = isset($data['payment_id']) && is_string($data['payment_id']) && trim($data['payment_id']) !== ''
        ? mb_substr(trim($data['payment_id']), 0, 100)
        : null;
    $incomingReqId = $paymentRequestId !== '' ? mb_substr($paymentRequestId, 0, 100) : null;
    $incomingChannel = xendit_extract_channel($data);
    if ($incomingPaymentId !== null || $incomingReqId !== null || $incomingChannel !== null) {
        $patch = $pdo->prepare(
            'UPDATE xendit_payment_session
             SET payment_id = COALESCE(?, payment_id),
                 payment_request_id = COALESCE(?, payment_request_id),
                 payment_channel = COALESCE(?, payment_channel),
                 last_webhook_event = COALESCE(?, last_webhook_event)
             WHERE xendit_session_id = ?'
        );
        $patch->execute([
            $incomingPaymentId,
            $incomingReqId,
            $incomingChannel,
            $event !== '' ? mb_substr($event, 0, 80) : null,
            $xenditSessionId,
        ]);
    }

    $remoteStatus = strtoupper(trim((string)($data['status'] ?? '')));

    if (
        $event === 'payment_session.completed' ||
        $event === 'payment.capture' ||
        $event === 'payment.succeeded' ||
        ($event === '' && $remoteStatus === 'COMPLETED')
    ) {
        // Cross-verify against Xendit's live GET /sessions/{id} API before finalizing
        if (!empty($sessionRow['payment_session_id'])) {
            $resp = xendit_http_request('GET', '/sessions/' . rawurlencode($sessionRow['payment_session_id']));
            if ($resp['status'] >= 200 && $resp['status'] < 300) {
                $live = $resp['body'];
                $liveStatus = strtoupper(trim((string)($live['status'] ?? '')));
                if ($liveStatus !== 'COMPLETED') {
                    ok([
                        'received' => true,
                        'reconciled' => false,
                        'event' => $event,
                        'remote_status' => $liveStatus,
                        'message' => 'Session is not yet COMPLETED on Xendit.',
                    ]);
                }
                // Merge channel/payment_id from webhook into authoritative session data
                $merged = array_merge($data, $live);
                if ($incomingChannel !== null && empty($merged['channel_code'])) {
                    $merged['channel_code'] = $incomingChannel;
                }
                if ($incomingPaymentId !== null && empty($merged['payment_id'])) {
                    $merged['payment_id'] = $incomingPaymentId;
                }
                if ($incomingReqId !== null && empty($merged['payment_request_id'])) {
                    $merged['payment_request_id'] = $incomingReqId;
                }
                $finalized = xendit_finalize_sale($xenditSessionId, $merged, 'webhook', $event !== '' ? $event : 'payment_session.completed');
                if (!empty($finalized['ignored_archived_test'])) {
                    ok([
                        'received' => true,
                        'ignored' => true,
                        'sale_id' => $finalized['sale_id'],
                        'message' => 'Archived unassigned test transaction is frozen and untouched.',
                    ]);
                }
                ok([
                    'received' => true,
                    'reconciled' => true,
                    'already_completed' => $finalized['already_completed'],
                    'sale_id' => $finalized['sale_id'],
                    'session_status' => 'COMPLETED',
                ]);
            }
        }

        // Fallback if live fetch failed transiently on a verified payment_session.completed webhook
        if ($event === 'payment_session.completed' && $remoteStatus === 'COMPLETED') {
            $finalized = xendit_finalize_sale($xenditSessionId, $data, 'webhook', $event);
            if (!empty($finalized['ignored_archived_test'])) {
                ok([
                    'received' => true,
                    'ignored' => true,
                    'sale_id' => $finalized['sale_id'],
                    'message' => 'Archived unassigned test transaction is frozen and untouched.',
                ]);
            }
            ok([
                'received' => true,
                'reconciled' => true,
                'already_completed' => $finalized['already_completed'],
                'sale_id' => $finalized['sale_id'],
                'session_status' => 'COMPLETED',
            ]);
        }

        fail('Unable to cross-verify payment session with Xendit API.', 502);
    }

    if ($event === 'payment_session.expired' || $remoteStatus === 'EXPIRED') {
        xendit_mark_session_terminal(
            $xenditSessionId,
            'EXPIRED',
            $event !== '' ? $event : 'payment_session.expired',
            'Xendit payment session expired before payment was completed.'
        );
        ok([
            'received' => true,
            'reconciled' => true,
            'sale_id' => (int)$sessionRow['sale_id'],
            'session_status' => 'EXPIRED',
        ]);
    }

    if (
        $event === 'payment.failure' ||
        $event === 'payment_request.failure' ||
        $remoteStatus === 'FAILED' ||
        $remoteStatus === 'CANCELED'
    ) {
        $failCode = trim((string)($data['failure_code'] ?? $data['failure_reason'] ?? ''));
        $reason = $failCode !== ''
            ? 'Payment failed (' . $failCode . ').'
            : 'Payment attempt failed or was declined.';
        $nextStatus = $remoteStatus === 'CANCELED' ? 'CANCELED' : 'FAILED';
        xendit_mark_session_terminal(
            $xenditSessionId,
            $nextStatus,
            $event !== '' ? $event : 'payment.failure',
            $reason
        );
        ok([
            'received' => true,
            'reconciled' => true,
            'sale_id' => (int)$sessionRow['sale_id'],
            'session_status' => $nextStatus,
        ]);
    }

    // Acknowledge any other Xendit event safely with 200 OK
    ok([
        'received' => true,
        'ignored' => true,
        'event' => $event !== '' ? $event : 'unknown',
    ]);
}
