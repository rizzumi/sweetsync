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

function currentUser(): ?array {
    if (empty($_SESSION['employee_id'])) return null;
    $stmt = db()->prepare('SELECT e.employee_id, e.full_name AS name, e.username, r.role_name, e.is_active FROM employee e JOIN role r ON r.role_id = e.role_id WHERE e.employee_id = ? LIMIT 1');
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
