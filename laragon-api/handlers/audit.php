<?php
declare(strict_types=1);

/*
 * Audit Log handler (Owner/Admin visible accountability trail).
 *
 * Gracefully checks whether `audit_log` (and optional `branch_id`) exist
 * in MySQL so the API continues working cleanly across migrations.
 */

function audit_table_exists(): bool {
    return schema_table_exists('audit_log');
}

/**
 * Records an immutable audit trail entry for an employee or system action.
 * Safe to call inside or outside a transaction.
 */
function record_audit(
    ?array $user,
    string $actionType,
    string $entityType,
    int|string|null $entityId,
    string $summary,
    ?PDO $pdo = null,
    ?int $branchId = null
): void {
    if (!audit_table_exists()) return;
    try {
        $conn = $pdo ?? db();
        $empId = isset($user['employee_id']) ? (int)$user['employee_id'] : null;
        $empName = trim((string)($user['name'] ?? 'System'));
        $empRole = trim((string)($user['role'] ?? 'system'));
        $cleanSummary = mb_substr(trim($summary), 0, 255);
        $cleanEntityId = $entityId !== null ? mb_substr((string)$entityId, 0, 50) : null;

        if ($branchId === null && isset($user['branch_id']) && $user['branch_id'] !== null) {
            $branchId = (int)$user['branch_id'];
        }

        if (audit_has_branch_column()) {
            $stmt = $conn->prepare(
                'INSERT INTO audit_log (employee_id, branch_id, employee_name, employee_role, action_type, entity_type, entity_id, summary, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            $stmt->execute([
                $empId,
                $branchId,
                $empName !== '' ? $empName : 'System',
                $empRole !== '' ? $empRole : 'system',
                mb_substr($actionType, 0, 40),
                mb_substr($entityType, 0, 30),
                $cleanEntityId,
                $cleanSummary,
                now_sql(),
            ]);
            return;
        }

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

function list_audit_logs(int $limit = 300, ?int $branchId = null): array {
    if (!audit_table_exists()) return [];
    $safeLimit = max(1, min(1000, $limit));
    $hasBranchCol = audit_has_branch_column() && branch_feature_ready();

    $where = [];
    $params = [];

    if ($hasBranchCol && $branchId !== null) {
        $where[] = 'a.branch_id = ?';
        $params[] = $branchId;
    }

    $whereSql = $where ? ('WHERE ' . implode(' AND ', $where)) : '';

    $sql = $hasBranchCol
        ? "SELECT a.audit_id, a.employee_id, a.branch_id, b.branch_code, b.branch_name,
                  a.employee_name, a.employee_role, a.action_type, a.entity_type,
                  a.entity_id, a.summary, a.created_at
           FROM audit_log a
           LEFT JOIN branch b ON b.branch_id = a.branch_id
           $whereSql
           ORDER BY a.created_at DESC, a.audit_id DESC
           LIMIT $safeLimit"
        : "SELECT a.audit_id, a.employee_id, a.employee_name, a.employee_role,
                  a.action_type, a.entity_type, a.entity_id, a.summary, a.created_at
           FROM audit_log a
           ORDER BY a.created_at DESC, a.audit_id DESC
           LIMIT $safeLimit";

    $stmt = db()->prepare($sql);
    $stmt->execute($params);
    $rows = $stmt->fetchAll();

    return array_map(fn($r) => [
        'audit_id' => (int)$r['audit_id'],
        'employee_id' => $r['employee_id'] !== null ? (int)$r['employee_id'] : null,
        'branch_id' => isset($r['branch_id']) && $r['branch_id'] !== null ? (int)$r['branch_id'] : null,
        'branch_code' => $r['branch_code'] ?? null,
        'branch_name' => $r['branch_name'] ?? null,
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
    $actor = requireOwner();
    $exists = audit_table_exists();
    $limit = int_value($_GET['limit'] ?? null) ?? 300;
    $branchId = resolve_read_branch_id($actor, $_GET['branch_id'] ?? null);
    ok([
        'audit_enabled' => $exists,
        'logs' => $exists ? list_audit_logs($limit, $branchId) : [],
    ]);
}
