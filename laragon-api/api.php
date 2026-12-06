<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/lib/helpers.php';
require_once __DIR__ . '/handlers/audit.php';
require_once __DIR__ . '/handlers/auth.php';
require_once __DIR__ . '/handlers/vendors.php';
require_once __DIR__ . '/handlers/catalog.php';
require_once __DIR__ . '/handlers/sales.php';
require_once __DIR__ . '/handlers/xendit.php';

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if (in_array($origin, ALLOWED_ORIGINS, true)) {
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Access-Control-Allow-Credentials: true');
    header('Vary: Origin');
}
header('Access-Control-Allow-Headers: Content-Type, X-Requested-With');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: same-origin');
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$forwardedProto = strtolower(trim(explode(',', (string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? ''))[0]));
$isSecure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || $forwardedProto === 'https';

// Persistent session storage for Railway (point SESSION_SAVE_PATH to your Railway Volume,
// e.g. /data/php-sessions, so logins survive container restarts and redeploys).
$sessionSavePath = trim(env_or('SESSION_SAVE_PATH', ''));
if ($sessionSavePath !== '') {
    if (!is_dir($sessionSavePath)) {
        @mkdir($sessionSavePath, 0700, true);
    }
    if (is_dir($sessionSavePath) && is_writable($sessionSavePath)) {
        $denyHtaccess = rtrim($sessionSavePath, '/\\') . '/.htaccess';
        if (!is_file($denyHtaccess)) {
            @file_put_contents($denyHtaccess, "Require all denied\nDeny from all\n");
        }
        session_save_path($sessionSavePath);
    } else {
        error_log('[SweetSync API] SESSION_SAVE_PATH is not writable: ' . $sessionSavePath);
    }
}

$sessionLifetime = max(1800, (int)env_or('SESSION_LIFETIME', '28800')); // default 8 hours
ini_set('session.gc_maxlifetime', (string)$sessionLifetime);
ini_set('session.use_strict_mode', '1');
ini_set('session.use_only_cookies', '1');

$requestedSameSite = ucfirst(strtolower(trim(env_or('SESSION_SAMESITE', 'Lax'))));
if (!in_array($requestedSameSite, ['Lax', 'Strict', 'None'], true)) {
    $requestedSameSite = 'Lax';
}
if ($requestedSameSite === 'None' && !$isSecure) {
    $requestedSameSite = 'Lax';
}

session_set_cookie_params([
    'lifetime' => 0,
    'path' => '/',
    'secure' => $isSecure,
    'httponly' => true,
    'samesite' => $requestedSameSite,
]);
session_start();

try {
    $action = $_GET['action'] ?? '';
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    // Auth, Branches & Employees
    if ($action === 'me') handle_me();
    if ($action === 'login' && $method === 'POST') handle_login();
    if ($action === 'logout' && $method === 'POST') handle_logout();
    if ($action === 'branches') handle_branches();
    if ($action === 'branch_save' && $method === 'POST') handle_branch_save();
    if ($action === 'users') handle_users();
    if ($action === 'create_user' && $method === 'POST') handle_create_user();
    if ($action === 'update_user_branch' && $method === 'POST') handle_update_user_branch();
    if ($action === 'toggle_user_status' && $method === 'POST') handle_toggle_user_status();
    if ($action === 'change_password' && $method === 'POST') handle_change_password();
    if ($action === 'update_profile' && $method === 'POST') handle_update_profile();
    if ($action === 'audit_logs') handle_audit_logs();

    // Vendors (Suppliers)
    if ($action === 'vendors') handle_vendors();
    if ($action === 'vendor_save' && $method === 'POST') handle_vendor_save();
    if ($action === 'vendor_delete' && $method === 'POST') handle_vendor_delete();

    // Products, Variants & Categories
    if ($action === 'catalog') handle_catalog();
    if ($action === 'product_save' && $method === 'POST') handle_product_save();
    if ($action === 'product_photo_upload' && $method === 'POST') handle_product_photo_upload();
    if ($action === 'product_photo_delete' && $method === 'POST') handle_product_photo_delete();
    if ($action === 'variant_save' && $method === 'POST') handle_variant_save();
    if ($action === 'variant_photo_upload' && $method === 'POST') handle_variant_photo_upload();
    if ($action === 'variant_photo_delete' && $method === 'POST') handle_variant_photo_delete();
    if ($action === 'variant_toggle' && $method === 'POST') handle_variant_toggle();

    // Inventory Movements
    if ($action === 'movements') handle_movements();
    if ($action === 'movement_create' && $method === 'POST') handle_movement_create();

    // Sales & Payments
    if ($action === 'sales') handle_sales();
    if ($action === 'sale_create' && $method === 'POST') handle_sale_create();
    if ($action === 'sale_status' && $method === 'POST') handle_sale_status();

    // Xendit Payment Sessions (TEST MODE ONLY)
    if ($action === 'xendit_session_create' && $method === 'POST') handle_xendit_session_create();
    if ($action === 'xendit_session_verify' && $method === 'POST') handle_xendit_session_verify();
    if ($action === 'xendit_webhook' && $method === 'POST') handle_xendit_webhook();

    // Full bootstrap snapshot for authenticated sessions
    if ($action === 'bootstrap') {
        $user = currentUser();
        if (!$user) {
            ok(['user' => null]);
        }

        assert_branch_schema_consistent();
        $branchEnabled = branch_feature_ready();
        $branches = [];
        $branchUnassigned = false;
        $viewBranchId = null;

        if ($branchEnabled) {
            if ($user['role'] !== 'owner') {
                $assigned = $user['branch_id'] ?? null;
                if ($assigned === null || $assigned < 1 || !find_branch((int)$assigned, true)) {
                    $branchUnassigned = true;
                } else {
                    $viewBranchId = (int)$assigned;
                    $branches = array_values(array_filter([find_branch($viewBranchId, true)]));
                }
            } else {
                $branches = list_branches(true);
                try {
                    $viewBranchId = resolve_read_branch_id($user, $_GET['branch_id'] ?? null);
                } catch (ApiException $e) {
                    if ($e->status === 422) {
                        $viewBranchId = null;
                    } else {
                        throw $e;
                    }
                }
            }
        }

        if ($branchUnassigned) {
            ok([
                'user' => $user,
                'branch_enabled' => true,
                'branch_unassigned' => true,
                'branches' => [],
                'active_branch_id' => null,
                'categories' => [],
                'products' => [],
                'variants' => [],
                'vendors' => [],
                'movements' => [],
                'sales' => [],
                'xendit_enabled' => xendit_is_configured(),
                'xendit_key_configured' => xendit_is_test_key(xendit_secret_key()),
                'xendit_table_ready' => xendit_table_exists(),
            ]);
        }

        $snap = catalog_snapshot($viewBranchId, $user['role'] === 'owner');
        ok([
            'user' => $user,
            'branch_enabled' => $branchEnabled,
            'branch_unassigned' => false,
            'branches' => $branches,
            'active_branch_id' => $viewBranchId ?? 'all',
            'categories' => $snap['categories'],
            'products' => $snap['products'],
            'variants' => $snap['variants'],
            'vendors' => array_map('vendor_row', db()->query('SELECT ' . VENDOR_COLUMNS . ' FROM vendor ORDER BY last_name, first_name, vendor_id')->fetchAll()),
            'movements' => list_movements(300, $viewBranchId, 'live'),
            'sales' => list_sales(300, $viewBranchId, 'live'),
            'xendit_enabled' => xendit_is_configured(),
            'xendit_key_configured' => xendit_is_test_key(xendit_secret_key()),
            'xendit_table_ready' => xendit_table_exists(),
        ]);
    }

    fail('Unknown API action.', 404);
} catch (ApiException $e) {
    respond(['success' => false, 'message' => $e->getMessage()], $e->status);
} catch (Throwable $e) {
    error_log('[SweetSync API] ' . $e->getMessage());
    respond([
        'success' => false,
        'message' => 'A server error occurred. Check the PHP error log and database connection.',
    ], 500);
}
