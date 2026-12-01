<?php
declare(strict_types=1);

/*
 * Vendors are SUPPLIERS of Aying's Homemade Pastillas (not customers).
 * They are intentionally not linked to sales from the frontend.
 */

const VENDOR_COLUMNS = "vendor_id, first_name, last_name, phone, email, address, DATE_FORMAT(date_registered, '%Y-%m-%d') AS date_registered";

function vendor_row(array $r): array {
    return [
        'vendor_id' => (int)$r['vendor_id'],
        'first_name' => $r['first_name'],
        'last_name' => $r['last_name'],
        'phone' => $r['phone'],
        'email' => $r['email'],
        'address' => $r['address'],
        'date_registered' => $r['date_registered'],
    ];
}

function find_vendor(int $id): ?array {
    $stmt = db()->prepare('SELECT ' . VENDOR_COLUMNS . ' FROM vendor WHERE vendor_id = ? LIMIT 1');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    return $row ? vendor_row($row) : null;
}

function handle_vendors(): never {
    requireUser();
    $rows = db()->query('SELECT ' . VENDOR_COLUMNS . ' FROM vendor ORDER BY last_name, first_name, vendor_id')->fetchAll();
    ok(['vendors' => array_map('vendor_row', $rows)]);
}

/** Creates a vendor (no vendor_id) or updates an existing one. */
function handle_vendor_save(): never {
    requireUser();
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

    try {
        if ($id) {
            if (!find_vendor($id)) fail('Vendor not found. It may have been deleted.', 404);
            $stmt = db()->prepare('UPDATE vendor SET first_name = ?, last_name = ?, phone = ?, email = ?, address = ?, date_registered = ? WHERE vendor_id = ?');
            $stmt->execute([$first, $last, $phone, $email, $address, $date, $id]);
            $status = 200;
        } else {
            $stmt = db()->prepare('INSERT INTO vendor (first_name, last_name, phone, email, address, date_registered) VALUES (?, ?, ?, ?, ?, ?)');
            $stmt->execute([$first, $last, $phone, $email, $address, $date]);
            $id = (int)db()->lastInsertId();
            $status = 201;
        }
    } catch (PDOException $e) {
        if (is_duplicate($e)) fail('Another vendor already uses that email address.', 409);
        throw $e;
    }
    ok(['vendor' => find_vendor($id)], $status);
}

function handle_vendor_delete(): never {
    requireOwner();
    $id = int_value(body()['vendor_id'] ?? null);
    if (!$id || $id < 1) fail('Invalid vendor.');
    if (!find_vendor($id)) fail('Vendor not found. It may have already been deleted.', 404);

    // The schema has sale.vendor_id (ON DELETE SET NULL). To protect historical records,
    // refuse to delete a vendor that is referenced anywhere instead of silently nulling it.
    $ref = db()->prepare('SELECT COUNT(*) FROM sale WHERE vendor_id = ?');
    $ref->execute([$id]);
    if ((int)$ref->fetchColumn() > 0) {
        fail('This vendor is referenced by existing records and cannot be deleted.', 409);
    }
    try {
        $stmt = db()->prepare('DELETE FROM vendor WHERE vendor_id = ?');
        $stmt->execute([$id]);
    } catch (PDOException $e) {
        if (in_array(mysql_error_code($e), [1451, 1217], true)) fail('This vendor is referenced by other records and cannot be deleted.', 409);
        throw $e;
    }
    ok(['vendor_id' => $id]);
}
