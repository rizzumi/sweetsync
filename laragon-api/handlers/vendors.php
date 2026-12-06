<?php
declare(strict_types=1);

/*
 * Vendors are SUPPLIERS of Aying's Homemade Pastillas (not customers).
 * They are intentionally not linked to sales from the frontend.
 */

const VENDOR_COLUMNS = "vendor_id, first_name, last_name, phone, email, address, DATE_FORMAT(date_registered, '%Y-%m-%d') AS date_registered";

function vendor_row(array $r): array {
    $row = [
        'vendor_id' => (int)$r['vendor_id'],
        'first_name' => $r['first_name'],
        'last_name' => $r['last_name'],
        'phone' => $r['phone'],
        'email' => $r['email'],
        'address' => $r['address'],
        'date_registered' => $r['date_registered'],
    ];
    $row['version_token'] = row_version_token([
        $row['first_name'],
        $row['last_name'],
        $row['phone'],
        $row['email'],
        $row['address'],
        $row['date_registered'],
    ]);
    return $row;
}

function find_vendor(int $id): ?array {
    $stmt = db()->prepare('SELECT ' . VENDOR_COLUMNS . ' FROM vendor WHERE vendor_id = ? LIMIT 1');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    return $row ? vendor_row($row) : null;
}

function handle_vendors(): never {
    $user = requireUser();
    resolve_read_branch_id($user, null);
    $rows = db()->query('SELECT ' . VENDOR_COLUMNS . ' FROM vendor ORDER BY last_name, first_name, vendor_id')->fetchAll();
    ok(['vendors' => array_map('vendor_row', $rows)]);
}

/** Creates a vendor (no vendor_id) or updates an existing one (Owner/Admin only). */
function handle_vendor_save(): never {
    $actor = requireOwner();
    $in = body();
    $id = isset($in['vendor_id']) && $in['vendor_id'] !== null ? int_value($in['vendor_id']) : null;
    if (isset($in['vendor_id']) && $in['vendor_id'] !== null && (!$id || $id < 1)) fail('Invalid vendor.');

    $first = str_field($in, 'first_name', 100, true, 'First name');
    $last = str_field($in, 'last_name', 100, true, 'Last name');
    $phone = str_field($in, 'phone', 30, false, 'Phone number');
    if ($phone !== null && !preg_match('/^[0-9+()\-\s]{7,30}$/', $phone)) fail('Enter a valid phone number (digits, spaces, +, - and parentheses only).');
    $email = str_field($in, 'email', 100, false, 'Email');
    if ($email !== null && !filter_var($email, FILTER_VALIDATE_EMAIL)) fail('Enter a valid email address.');
    $address = str_field($in, 'address', 255, false, 'Address');
    $date = trim((string)($in['date_registered'] ?? ''));
    if ($date === '') $date = date('Y-m-d');
    if (!valid_ymd($date)) fail('Enter a valid registration date.');
    if ($date > date('Y-m-d')) fail('Registration date cannot be in the future.');
    $expectedVersion = str_field($in, 'expected_version', 32, false, 'Version token');

    try {
        [$savedId, $status] = tx(function (PDO $pdo) use ($actor, $id, $first, $last, $phone, $email, $address, $date, $expectedVersion) {
            if ($id) {
                $lock = $pdo->prepare('SELECT ' . VENDOR_COLUMNS . ' FROM vendor WHERE vendor_id = ? FOR UPDATE');
                $lock->execute([$id]);
                $existing = $lock->fetch();
                if (!$existing) fail('Vendor not found. It may have been deleted.', 404);
                if ($expectedVersion !== null && vendor_row($existing)['version_token'] !== $expectedVersion) {
                    fail('This vendor was modified by another user while you were editing. Close and reopen to see the latest details.', 409);
                }
                $stmt = $pdo->prepare('UPDATE vendor SET first_name = ?, last_name = ?, phone = ?, email = ?, address = ?, date_registered = ? WHERE vendor_id = ?');
                $stmt->execute([$first, $last, $phone, $email, $address, $date, $id]);
                record_audit($actor, 'vendor_update', 'vendor', $id, "Updated supplier $first $last", $pdo);
                return [$id, 200];
            } else {
                $stmt = $pdo->prepare('INSERT INTO vendor (first_name, last_name, phone, email, address, date_registered) VALUES (?, ?, ?, ?, ?, ?)');
                $stmt->execute([$first, $last, $phone, $email, $address, $date]);
                $newId = (int)$pdo->lastInsertId();
                record_audit($actor, 'vendor_create', 'vendor', $newId, "Added supplier $first $last", $pdo);
                return [$newId, 201];
            }
        });
    } catch (PDOException $e) {
        if (is_duplicate($e)) fail('Another vendor already uses that email address.', 409);
        throw $e;
    }
    ok(['vendor' => find_vendor($savedId)], $status);
}

function handle_vendor_delete(): never {
    $actor = requireOwner();
    $id = int_value(body()['vendor_id'] ?? null);
    if (!$id || $id < 1) fail('Invalid vendor.');

    try {
        tx(function (PDO $pdo) use ($actor, $id) {
            $lock = $pdo->prepare('SELECT ' . VENDOR_COLUMNS . ' FROM vendor WHERE vendor_id = ? FOR UPDATE');
            $lock->execute([$id]);
            $existing = $lock->fetch();
            if (!$existing) fail('Vendor not found. It may have already been deleted.', 404);

            // The schema has sale.vendor_id (ON DELETE SET NULL). To protect historical records,
            // refuse to delete a vendor that is referenced anywhere instead of silently nulling it.
            $ref = $pdo->prepare('SELECT COUNT(*) FROM sale WHERE vendor_id = ?');
            $ref->execute([$id]);
            if ((int)$ref->fetchColumn() > 0) {
                fail('This vendor is referenced by existing records and cannot be deleted.', 409);
            }
            $stmt = $pdo->prepare('DELETE FROM vendor WHERE vendor_id = ?');
            $stmt->execute([$id]);
            record_audit($actor, 'vendor_delete', 'vendor', $id, "Deleted supplier {$existing['first_name']} {$existing['last_name']}", $pdo);
        });
    } catch (PDOException $e) {
        if (in_array(mysql_error_code($e), [1451, 1217], true)) fail('This vendor is referenced by other records and cannot be deleted.', 409);
        throw $e;
    }
    ok(['vendor_id' => $id]);
}
