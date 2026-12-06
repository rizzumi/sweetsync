<?php
declare(strict_types=1);

/** Error that is safe to show to the user. Thrown with fail(); converted to JSON by api.php. */
final class ApiException extends RuntimeException {
    public int $status;
    public function __construct(string $message, int $status = 422) {
        parent::__construct($message);
        $this->status = $status;
    }
}

function respond(array $data, int $status = 200): never {
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

/** Successful response. Never call ok() inside tx(); return from the closure instead. */
function ok(array $data = [], int $status = 200): never {
    respond(['success' => true] + $data, $status);
}

function fail(string $message, int $status = 422): never {
    throw new ApiException($message, $status);
}

function body(): array {
    $data = json_decode(file_get_contents('php://input') ?: '{}', true);
    return is_array($data) ? $data : [];
}

/** Cached schema check helpers so code degrades safely before migrations run. */
function schema_table_exists(string $table): bool {
    static $cache = [];
    if (array_key_exists($table, $cache)) return $cache[$table];
    try {
        $stmt = db()->prepare(
            'SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?'
        );
        $stmt->execute([$table]);
        $cache[$table] = ((int)$stmt->fetchColumn()) > 0;
    } catch (Throwable) {
        $cache[$table] = false;
    }
    return $cache[$table];
}

function schema_column_exists(string $table, string $column): bool {
    static $cache = [];
    $key = $table . '.' . $column;
    if (array_key_exists($key, $cache)) return $cache[$key];
    try {
        $stmt = db()->prepare(
            'SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?'
        );
        $stmt->execute([$table, $column]);
        $cache[$key] = ((int)$stmt->fetchColumn()) > 0;
    } catch (Throwable) {
        $cache[$key] = false;
    }
    return $cache[$key];
}

function branch_schema_flags(): array {
    return [
        'branch_table' => schema_table_exists('branch'),
        'employee_branch' => schema_column_exists('employee', 'branch_id'),
        'sale_branch' => schema_column_exists('sale', 'branch_id'),
        'sale_test' => schema_column_exists('sale', 'is_test_data'),
        'movement_branch' => schema_column_exists('inventory_movement', 'branch_id'),
        'movement_test' => schema_column_exists('inventory_movement', 'is_test_data'),
    ];
}

function branch_feature_ready(): bool {
    $flags = branch_schema_flags();
    return !in_array(false, $flags, true);
}

/** True when Migration 004 was started but not all core branch/test tables or columns exist yet. */
function branch_migration_partial(): bool {
    $flags = branch_schema_flags();
    return in_array(true, $flags, true) && in_array(false, $flags, true);
}

/** Fails closed during a partially applied Migration 004 to prevent data/flag mismatches. */
function assert_branch_schema_consistent(): void {
    if (branch_migration_partial()) {
        fail('Database migration 004 is partially applied. Operational requests are paused until migration finishes.', 503);
    }
}

function sale_has_test_data_column(): bool {
    return schema_column_exists('sale', 'is_test_data');
}

function movement_has_test_data_column(): bool {
    return schema_column_exists('inventory_movement', 'is_test_data');
}

function audit_has_branch_column(): bool {
    return schema_table_exists('audit_log')
        && schema_column_exists('audit_log', 'branch_id');
}

function branch_row(array $r): array {
    return [
        'branch_id' => (int)$r['branch_id'],
        'branch_code' => $r['branch_code'],
        'branch_name' => $r['branch_name'],
        'address' => $r['address'] !== null && $r['address'] !== '' ? (string)$r['address'] : null,
        'phone' => $r['phone'] !== null && $r['phone'] !== '' ? (string)$r['phone'] : null,
        'is_active' => (bool)$r['is_active'],
    ];
}

function list_branches(bool $activeOnly = true): array {
    if (!branch_feature_ready()) return [];
    $where = $activeOnly ? 'WHERE is_active = 1' : '';
    $rows = db()->query(
        "SELECT branch_id, branch_code, branch_name, address, phone, is_active
         FROM branch
         $where
         ORDER BY branch_id"
    )->fetchAll();
    return array_map('branch_row', $rows);
}

function find_branch(int $branchId, bool $requireActive = true): ?array {
    if (!branch_feature_ready() || $branchId < 1) return null;
    $sql = 'SELECT branch_id, branch_code, branch_name, address, phone, is_active
            FROM branch
            WHERE branch_id = ?' . ($requireActive ? ' AND is_active = 1' : '') . ' LIMIT 1';
    $stmt = db()->prepare($sql);
    $stmt->execute([$branchId]);
    $row = $stmt->fetch();
    return $row ? branch_row($row) : null;
}

function currentUser(): ?array {
    if (empty($_SESSION['employee_id'])) return null;
    $hasBranch = branch_feature_ready();
    $sql = $hasBranch
        ? 'SELECT e.employee_id, e.full_name AS name, e.username, r.role_name, e.is_active,
                  e.branch_id, b.branch_code, b.branch_name
           FROM employee e
           JOIN role r ON r.role_id = e.role_id
           LEFT JOIN branch b ON b.branch_id = e.branch_id
           WHERE e.employee_id = ? LIMIT 1'
        : 'SELECT e.employee_id, e.full_name AS name, e.username, r.role_name, e.is_active
           FROM employee e
           JOIN role r ON r.role_id = e.role_id
           WHERE e.employee_id = ? LIMIT 1';
    $stmt = db()->prepare($sql);
    $stmt->execute([$_SESSION['employee_id']]);
    $row = $stmt->fetch();
    if (!$row || !(int)$row['is_active']) {
        $_SESSION = [];
        session_destroy();
        return null;
    }
    return map_user($row);
}

function map_user(array $row): array {
    return [
        'employee_id' => (int)$row['employee_id'],
        'name' => $row['name'],
        'username' => $row['username'],
        'role' => $row['role_name'] === 'Owner/Admin' ? 'owner' : 'staff',
        'is_active' => (bool)$row['is_active'],
        'branch_id' => isset($row['branch_id']) && $row['branch_id'] !== null ? (int)$row['branch_id'] : null,
        'branch_code' => isset($row['branch_code']) && $row['branch_code'] !== '' ? (string)$row['branch_code'] : null,
        'branch_name' => isset($row['branch_name']) && $row['branch_name'] !== '' ? (string)$row['branch_name'] : null,
    ];
}

function requireUser(): array {
    $user = currentUser();
    if (!$user) fail('Please sign in again.', 401);
    return $user;
}

function requireOwner(): array {
    $user = requireUser();
    if ($user['role'] !== 'owner') fail('Only the owner can perform this action.', 403);
    return $user;
}

/**
 * Resolves the target branch_id for READ operations.
 * - Staff are ALWAYS locked to their own assigned branch_id (ignoring client input).
 * - Unassigned staff fail closed with HTTP 403.
 * - Owners may request 'all'/null (returns null) or a valid active branch_id.
 */
function resolve_read_branch_id(array $user, mixed $requested = null): ?int {
    assert_branch_schema_consistent();
    if (!branch_feature_ready()) return null;

    if ($user['role'] !== 'owner') {
        $assigned = $user['branch_id'] ?? null;
        if ($assigned === null || $assigned < 1) {
            fail('Your account is not assigned to a branch yet. Please ask the owner to assign your branch.', 403);
        }
        if (!find_branch((int)$assigned, true)) {
            fail('Your assigned branch is currently inactive. Please contact the owner.', 403);
        }
        return (int)$assigned;
    }

    if ($requested === null) return null;
    if (is_string($requested)) {
        $trimmed = trim($requested);
        if ($trimmed === '' || strtolower($trimmed) === 'all') {
            return null;
        }
    }

    $branchId = int_value($requested);
    if (!$branchId || $branchId < 1 || !find_branch($branchId, true)) {
        fail('Invalid or inactive branch selected.', 422);
    }
    return $branchId;
}

/**
 * Resolves a mandatory concrete branch_id for WRITE operations (sales, stock movements, etc.).
 * - Staff are locked to their assigned branch_id; explicit attempts to specify another branch or 'all' return HTTP 403.
 * - Owners MUST supply a concrete active branch_id ('all'/null is rejected with HTTP 422).
 */
function resolve_write_branch_id(array $user, mixed $requested = null): ?int {
    assert_branch_schema_consistent();
    if (!branch_feature_ready()) return null;

    if ($user['role'] !== 'owner') {
        $assigned = $user['branch_id'] ?? null;
        if ($assigned === null || $assigned < 1) {
            fail('Your account is not assigned to a branch yet. Please ask the owner to assign your branch.', 403);
        }
        if (!find_branch((int)$assigned, true)) {
            fail('Your assigned branch is currently inactive. Please contact the owner.', 403);
        }
        if ($requested !== null && (!is_string($requested) || trim($requested) !== '')) {
            if (is_string($requested) && strtolower(trim($requested)) === 'all') {
                fail('Staff accounts cannot record transactions across all branches.', 403);
            }
            $reqId = int_value($requested);
            if ($reqId === null || $reqId !== (int)$assigned) {
                fail('You do not have permission to record transactions for another branch.', 403);
            }
        }
        return (int)$assigned;
    }

    if (is_string($requested) && strtolower(trim($requested)) === 'all') {
        fail('Select a specific branch (Cabiao or Pampanga) before recording this transaction.', 422);
    }

    $branchId = int_value($requested);
    if (!$branchId || $branchId < 1) {
        fail('Select a specific branch (Cabiao or Pampanga) before recording this transaction.', 422);
    }
    if (!find_branch($branchId, true)) {
        fail('Selected branch does not exist or is inactive.', 422);
    }
    return $branchId;
}

/**
 * Enforces record-level branch isolation when a user acts on a specific existing sale/record.
 */
function assert_record_branch_access(array $user, ?int $recordBranchId): void {
    if (!branch_feature_ready() || $user['role'] === 'owner') return;

    $assigned = $user['branch_id'] ?? null;
    if ($assigned === null || $assigned < 1) {
        fail('Your account is not assigned to a branch yet. Please ask the owner to assign your branch.', 403);
    }
    if ($recordBranchId === null || $recordBranchId !== (int)$assigned) {
        fail('You do not have permission to access records from another branch.', 403);
    }
}

/**
 * Resolves whether an endpoint should query live records ('live') or Owner-only
 * archived test records ('only').
 * Staff are strictly locked to 'live'.
 */
function resolve_test_data_mode(array $user, mixed $requested, bool $allowAll = false): string {
    $raw = strtolower(trim((string)($requested ?? 'live')));
    if ($raw === '' || $raw === 'live') {
        return 'live';
    }
    if ($user['role'] !== 'owner') {
        fail('Only the owner can view archived test data.', 403);
    }
    if ($raw === 'only') return 'only';
    if ($allowAll && $raw === 'all') return 'all';
    fail('Invalid record filter.', 422);
}

/** Trimmed string field with length validation. Returns null for empty optional fields. */
function str_field(array $in, string $key, int $max, bool $required, string $label): ?string {
    $value = trim((string)($in[$key] ?? ''));
    if ($value === '') {
        if ($required) fail("$label is required.");
        return null;
    }
    if (mb_strlen($value) > $max) fail("$label must be at most $max characters.");
    return $value;
}

function int_value(mixed $value): ?int {
    if (is_int($value)) return $value;
    if (is_string($value) && preg_match('/^-?\d{1,10}$/', trim($value))) return (int)trim($value);
    if (is_float($value) && floor($value) === $value && abs($value) < 2147483647) return (int)$value;
    return null;
}

function valid_ymd(string $value): bool {
    if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $value, $m)) return false;
    return checkdate((int)$m[2], (int)$m[3], (int)$m[1]);
}

/** Optional YYYY-MM-DD query-string parameter. */
function date_param(string $key): ?string {
    $value = trim((string)($_GET[$key] ?? ''));
    if ($value === '') return null;
    if (!valid_ymd($value)) fail("Invalid date for '$key'. Use YYYY-MM-DD.");
    return $value;
}

function now_sql(): string {
    return date('Y-m-d H:i:s');
}

function placeholders(int $count): string {
    return implode(',', array_fill(0, $count, '?'));
}

/** Money helpers: all arithmetic is done in integer centavos to avoid float drift. */
function to_cents(mixed $value): int {
    return (int)round(((float)$value) * 100);
}
function from_cents(int $cents): float {
    return round($cents / 100, 2);
}

/** Runs $fn inside a transaction. Rolls back on any error and rethrows it. */
function tx(callable $fn): mixed {
    $pdo = db();
    $pdo->beginTransaction();
    try {
        $result = $fn($pdo);
        $pdo->commit();
        return $result;
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

function mysql_error_code(PDOException $e): int {
    return (int)($e->errorInfo[1] ?? 0);
}
function is_duplicate(PDOException $e): bool {
    return mysql_error_code($e) === 1062;
}

/** Deterministic optimistic-concurrency version token computed from editable fields. */
function row_version_token(array $values): string {
    $normalized = array_map(
        fn($v) => $v === null ? '__NULL__' : (is_bool($v) ? ($v ? '1' : '0') : (string)$v),
        $values
    );
    return substr(hash('sha256', implode("\x1f", $normalized)), 0, 16);
}
