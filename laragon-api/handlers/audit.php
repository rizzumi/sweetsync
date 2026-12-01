<?php
declare(strict_types=1);

/*
 * Audit Log handler (Owner/Admin visible accountability trail).
 *
 * Gracefully checks whether `audit_log` exists in MySQL so the API continues
 * working cleanly before migration `001_audit_log.sql` is executed manually.
 */

function audit_table_exists(): bool {
    static $exists = null;
    if (is_bool($exists)) return $exists;
    try {
        $stmt = db()->prepare(
            'SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?'
        );
        $stmt->execute(['audit_log']);
        $exists = ((int)$stmt->fetchColumn()) > 0;
    } catch (Throwable) {
        $exists = false;
    }
    return $exists;
}

/**
 * Records an immutable audit trail entry for an employee action.
 * Safe to call inside or outside a transaction.
 */
function record_audit(
    ?array $user,
    string $actionType,
    string $entityType,
    int|string|null $entityId,
    string $summary,
    ?PDO $pdo = null
): void {
    if (!audit_table_exists()) return;
    try {
        $conn = $pdo ?? db();
        $empId = isset($user['employee_id']) ? (int)$user['employee_id'] : null;
        $empName = trim((string)($user['name'] ?? 'System'));
        $empRole = trim((string)($user['role'] ?? 'system'));
        $cleanSummary = mb_substr(trim($summary), 0, 255);
        $cleanEntityId = $entityId !== null ? mb_substr((string)$entityId, 0, 50) : null;

        $stmt = $conn->prepare(
            'INSERT INTO audit_log (employee_id, employee_name, employee_role, action_type, entity_type, entity_id, summary, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $empId,
            $empName !== '' ? $empName : 'System',
            $empRole !== '' ? $empRole : 'system',
            mb_substr($actionType, 0, 40),
            mb_substr($entityType, 0, 30),
            $cleanEntityId,
            $cleanSummary,
            now_sql(),
        ]);
    } catch (Throwable $e) {
        // Audit logging must never leak internal DB errors to the UI
        error_log('[SweetSync Audit] ' . $e->getMessage());
    }
}

function list_audit_logs(int $limit = 300): array {
    if (!audit_table_exists()) return [];
    $safeLimit = max(1, min(1000, $limit));
    $sql = 'SELECT audit_id, employee_id, employee_name, employee_role, action_type, entity_type, entity_id, summary, created_at
            FROM audit_log
            ORDER BY created_at DESC, audit_id DESC
            LIMIT ' . $safeLimit;
    $rows = db()->query($sql)->fetchAll();
    return array_map(fn($r) => [
        'audit_id' => (int)$r['audit_id'],
        'employee_id' => $r['employee_id'] !== null ? (int)$r['employee_id'] : null,
        'employee_name' => $r['employee_name'],
        'employee_role' => $r['employee_role'],
        'action_type' => $r['action_type'],
        'entity_type' => $r['entity_type'],
        'entity_id' => $r['entity_id'],
        'summary' => $r['summary'],
        'created_at' => $r['created_at'],
    ], $rows);
}

/** Owner/Admin-only endpoint returning recent audit log entries. */
function handle_audit_logs(): never {
    requireOwner();
    $exists = audit_table_exists();
    $limit = int_value($_GET['limit'] ?? null) ?? 300;
    ok([
        'audit_enabled' => $exists,
        'logs' => $exists ? list_audit_logs($limit) : [],
    ]);
}
