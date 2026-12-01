<?php
declare(strict_types=1);

/*
 * Sales, Sale Items, Payments, and Inventory Deductions.
 *
 * CRITICAL RULES:
 * - Walk-in transactions are always stored with vendor_id = NULL.
 * - Vendors are suppliers and must never be attached to customer sales.
 * - Inventory is deducted ONLY when sale_status === 'completed', with a guard
 *   against double deduction (checking existing inventory_movement linked to sale_item_id).
 * - Voiding a completed sale writes a 'return' inventory_movement to restore stock.
 */

function list_sales(int $limit = 300): array {
    $pdo = db();
    $sql = 'SELECT s.sale_id, s.receipt_no, s.sale_date, s.employee_id, e.full_name AS employee_name,
                   s.sale_status, s.discount
            FROM sale s
            JOIN employee e ON e.employee_id = s.employee_id
            ORDER BY s.sale_date DESC, s.sale_id DESC
            LIMIT ' . max(1, min(1000, $limit));
    $salesRows = $pdo->query($sql)->fetchAll();
    if (!$salesRows) return [];

    $saleIds = array_map(fn($r) => (int)$r['sale_id'], $salesRows);
    $inClause = placeholders(count($saleIds));

    $itemStmt = $pdo->prepare(
        "SELECT si.sale_item_id, si.sale_id, si.variant_id, pv.sku, pv.variant_name, p.product_id, p.product_name,
                si.qty, si.unit_price
         FROM sale_item si
         JOIN product_variant pv ON pv.variant_id = si.variant_id
         JOIN product p ON p.product_id = pv.product_id
         WHERE si.sale_id IN ($inClause)
         ORDER BY si.sale_item_id"
    );
    $itemStmt->execute($saleIds);
    $itemsBySale = [];
    foreach ($itemStmt->fetchAll() as $ir) {
        $sid = (int)$ir['sale_id'];
        $itemsBySale[$sid][] = [
            'sale_item_id' => (int)$ir['sale_item_id'],
            'variant_id' => (int)$ir['variant_id'],
            'product_id' => (int)$ir['product_id'],
            'sku' => $ir['sku'],
            'product_name' => $ir['product_name'],
            'variant_name' => $ir['variant_name'],
            'qty' => (int)$ir['qty'],
            'unit_price' => (float)$ir['unit_price'],
        ];
    }

    $payStmt = $pdo->prepare(
        "SELECT payment_id, sale_id, payment_date, payment_method, payment_type, amount, reference_no
         FROM payment
         WHERE sale_id IN ($inClause)
         ORDER BY payment_id"
    );
    $payStmt->execute($saleIds);
    $paymentsBySale = [];
    foreach ($payStmt->fetchAll() as $pr) {
        $sid = (int)$pr['sale_id'];
        $paymentsBySale[$sid][] = [
            'payment_id' => (int)$pr['payment_id'],
            'payment_date' => $pr['payment_date'],
            'payment_method' => $pr['payment_method'],
            'payment_type' => $pr['payment_type'],
            'amount' => (float)$pr['amount'],
            'reference_no' => $pr['reference_no'],
        ];
    }

    $xenditBySale = function_exists('list_latest_xendit_sessions_by_sale')
        ? list_latest_xendit_sessions_by_sale($saleIds)
        : [];

    $out = [];
    foreach ($salesRows as $sr) {
        $sid = (int)$sr['sale_id'];
        $items = $itemsBySale[$sid] ?? [];
        $payments = $paymentsBySale[$sid] ?? [];
        $xenditSession = $xenditBySale[$sid] ?? null;
        $subtotalCents = 0;
        foreach ($items as $it) {
            $subtotalCents += $it['qty'] * to_cents($it['unit_price']);
        }
        $discountCents = to_cents($sr['discount']);
        $totalCents = max(0, $subtotalCents - $discountCents);
        $primaryMethod = $payments[0]['payment_method'] ?? 'cash';
        $referenceNo = $payments[0]['reference_no'] ?? ($xenditSession ? $xenditSession['reference_id'] : null);

        $out[] = [
            'sale_id' => $sid,
            'receipt_no' => $sr['receipt_no'],
            'sale_date' => $sr['sale_date'],
            'employee_id' => (int)$sr['employee_id'],
            'employee_name' => $sr['employee_name'],
            'sale_status' => $sr['sale_status'],
            'subtotal' => from_cents($subtotalCents),
            'discount' => from_cents($discountCents),
            'total_due' => from_cents($totalCents),
            'payment_method' => $primaryMethod,
            'reference_no' => $referenceNo,
            'items' => $items,
            'payments' => $payments,
            'xendit_session' => $xenditSession,
        ];
    }
    return $out;
}

function handle_sales(): never {
    requireUser();
    ok(['sales' => list_sales()]);
}

function next_receipt_no(PDO $pdo): string {
    $row = $pdo->query("SELECT receipt_no FROM sale WHERE receipt_no REGEXP '^AY-[0-9]+$' ORDER BY CAST(SUBSTRING(receipt_no, 4) AS UNSIGNED) DESC LIMIT 1 FOR UPDATE")->fetch();
    $lastNum = $row ? (int)substr($row['receipt_no'], 3) : 1000;
    return 'AY-' . ($lastNum + 1);
}

/**
 * Ensures inventory is deducted for all items of a completed sale exactly once.
 * Locks affected product_variant rows in ascending variant_id order to avoid deadlocks
 * and prevent concurrent sales from driving stock below zero.
 */
function deduct_sale_inventory(PDO $pdo, int $saleId, int $employeeId, string $receiptNo, bool $allowOverride): void {
    $stmt = $pdo->prepare('SELECT sale_item_id, variant_id, qty FROM sale_item WHERE sale_id = ? ORDER BY variant_id ASC, sale_item_id ASC');
    $stmt->execute([$saleId]);
    $items = $stmt->fetchAll();

    $lockVar = $pdo->prepare('SELECT variant_id FROM product_variant WHERE variant_id = ? FOR UPDATE');
    $chkMove = $pdo->prepare("SELECT COUNT(*) FROM inventory_movement WHERE sale_item_id = ? AND movement_type = 'sale'");
    $chkStock = $pdo->prepare('SELECT COALESCE(SUM(qty_change), 0) FROM inventory_movement WHERE variant_id = ?');
    $insMove = $pdo->prepare("INSERT INTO inventory_movement (variant_id, employee_id, sale_item_id, movement_date, movement_type, qty_change, remarks) VALUES (?, ?, ?, ?, 'sale', ?, ?)");

    foreach ($items as $item) {
        $saleItemId = (int)$item['sale_item_id'];
        $variantId = (int)$item['variant_id'];
        $qty = (int)$item['qty'];

        // Serialize concurrent deductions on the same SKU
        $lockVar->execute([$variantId]);

        // Safeguard against double deduction
        $chkMove->execute([$saleItemId]);
        if ((int)$chkMove->fetchColumn() > 0) {
            continue;
        }

        if (!$allowOverride) {
            $chkStock->execute([$variantId]);
            $stock = (int)$chkStock->fetchColumn();
            if ($stock < $qty) {
                fail("Insufficient stock for variant #$variantId (on hand: $stock, required: $qty).");
            }
        }

        $insMove->execute([
            $variantId,
            $employeeId,
            $saleItemId,
            now_sql(),
            -$qty,
            "Sale $receiptNo",
        ]);
    }
}

function handle_sale_create(): never {
    $user = requireUser();
    $in = body();
    $rawItems = $in['items'] ?? null;
    if (!is_array($rawItems) || count($rawItems) === 0) fail('Add at least one item to the sale.');

    $clientRequestId = str_field($in, 'client_request_id', 64, false, 'Request token');
    if ($clientRequestId !== null) {
        $recent = isset($_SESSION['recent_sale_tokens']) && is_array($_SESSION['recent_sale_tokens'])
            ? $_SESSION['recent_sale_tokens']
            : [];
        if (isset($recent[$clientRequestId])) {
            fail('This sale was already submitted (duplicate request blocked). Check Sales History.', 409);
        }
    }

    $status = trim((string)($in['sale_status'] ?? 'completed'));
    if (!in_array($status, ['draft', 'completed'], true)) fail('Invalid sale status.');

    $method = trim((string)($in['payment_method'] ?? 'cash'));
    if (!in_array($method, ['cash', 'gcash', 'bank_transfer', 'card', 'other'], true)) fail('Choose a valid payment method.');

    $discount = round(max(0.0, (float)($in['discount'] ?? 0)), 2);
    $referenceNo = str_field($in, 'reference_no', 100, false, 'Reference / note');
    $allowOverride = !empty($in['allow_override']) && $user['role'] === 'owner';

    $result = tx(function (PDO $pdo) use ($user, $rawItems, $status, $method, $discount, $referenceNo, $allowOverride) {
        $receiptNo = next_receipt_no($pdo);
        $now = now_sql();

        $insSale = $pdo->prepare('INSERT INTO sale (receipt_no, sale_date, vendor_id, employee_id, sale_status, discount) VALUES (?, ?, NULL, ?, ?, ?)');
        $insSale->execute([$receiptNo, $now, $user['employee_id'], $status, $discount]);
        $saleId = (int)$pdo->lastInsertId();

        $getVar = $pdo->prepare('SELECT variant_id, price, is_active FROM product_variant WHERE variant_id = ? LIMIT 1');
        $insItem = $pdo->prepare('INSERT INTO sale_item (sale_id, variant_id, qty, unit_price) VALUES (?, ?, ?, ?)');

        $subtotalCents = 0;
        $seenVariants = [];
        $itemCount = 0;
        foreach ($rawItems as $line) {
            if (!is_array($line)) fail('Invalid sale line item.');
            $variantId = int_value($line['variant_id'] ?? null);
            $qty = int_value($line['qty'] ?? null);
            if (!$variantId || !$qty || $qty < 1) fail('Each item must have a valid variant and quantity.');
            if (isset($seenVariants[$variantId])) fail('Duplicate product variant in sale items.');
            $seenVariants[$variantId] = true;

            $getVar->execute([$variantId]);
            $v = $getVar->fetch();
            if (!$v || !(int)$v['is_active'] || $v['price'] === null) {
                fail("Product variant #$variantId is inactive or has no price.");
            }
            $unitPrice = isset($line['unit_price']) && (float)$line['unit_price'] > 0
                ? round((float)$line['unit_price'], 2)
                : (float)$v['price'];

            $insItem->execute([$saleId, $variantId, $qty, $unitPrice]);
            $subtotalCents += $qty * to_cents($unitPrice);
            $itemCount += $qty;
        }

        if (to_cents($discount) > $subtotalCents) {
            fail('Discount cannot exceed the sale subtotal.');
        }

        $totalDue = from_cents(max(0, $subtotalCents - to_cents($discount)));

        if ($status === 'completed' && $totalDue > 0) {
            $insPay = $pdo->prepare("INSERT INTO payment (sale_id, employee_id, payment_date, payment_method, payment_type, amount, reference_no) VALUES (?, ?, ?, ?, 'payment', ?, ?)");
            $insPay->execute([$saleId, $user['employee_id'], $now, $method, $totalDue, $referenceNo]);
        }

        if ($status === 'completed') {
            deduct_sale_inventory($pdo, $saleId, $user['employee_id'], $receiptNo, $allowOverride);
        }

        record_audit(
            $user,
            'sale_create',
            'sale',
            $saleId,
            "Recorded $status sale $receiptNo ($itemCount pcs, PHP " . number_format($totalDue, 2) . ", $method)",
            $pdo
        );

        return $saleId;
    });

    if ($clientRequestId !== null) {
        $recent = isset($_SESSION['recent_sale_tokens']) && is_array($_SESSION['recent_sale_tokens'])
            ? $_SESSION['recent_sale_tokens']
            : [];
        $recent[$clientRequestId] = $result;
        if (count($recent) > 50) {
            $recent = array_slice($recent, -50, null, true);
        }
        $_SESSION['recent_sale_tokens'] = $recent;
    }

    ok([
        'sale_id' => $result,
        'sales' => list_sales(),
        'movements' => list_movements(),
    ] + catalog_snapshot(), 201);
}

function handle_sale_status(): never {
    $user = requireUser();
    $in = body();
    $saleId = int_value($in['sale_id'] ?? null);
    if (!$saleId || $saleId < 1) fail('Invalid sale.');
    $nextStatus = trim((string)($in['sale_status'] ?? ''));
    if (!in_array($nextStatus, ['draft', 'completed', 'voided'], true)) fail('Invalid target sale status.');
    $method = trim((string)($in['payment_method'] ?? 'cash'));
    if (!in_array($method, ['cash', 'gcash', 'bank_transfer', 'card', 'other'], true)) {
        $method = 'cash';
    }

    if ($nextStatus === 'voided' && $user['role'] !== 'owner') {
        fail('Only the owner can void a sale.', 403);
    }

    tx(function (PDO $pdo) use ($user, $saleId, $nextStatus, $method) {
        $stmt = $pdo->prepare('SELECT sale_id, receipt_no, sale_status, discount FROM sale WHERE sale_id = ? FOR UPDATE');
        $stmt->execute([$saleId]);
        $sale = $stmt->fetch();
        if (!$sale) fail('Sale not found.', 404);

        $prevStatus = $sale['sale_status'];
        if ($prevStatus === $nextStatus) return;

        $receiptNo = $sale['receipt_no'];
        $now = now_sql();

        if ($nextStatus === 'completed' && $prevStatus !== 'completed') {
            deduct_sale_inventory($pdo, $saleId, $user['employee_id'], $receiptNo, $user['role'] === 'owner');

            // Ensure payment record exists
            $payCount = $pdo->prepare("SELECT COUNT(*) FROM payment WHERE sale_id = ? AND payment_type = 'payment'");
            $payCount->execute([$saleId]);
            if ((int)$payCount->fetchColumn() === 0) {
                $sumStmt = $pdo->prepare('SELECT COALESCE(SUM(qty * unit_price), 0) FROM sale_item WHERE sale_id = ?');
                $sumStmt->execute([$saleId]);
                $subtotal = (float)$sumStmt->fetchColumn();
                $totalDue = max(0.0, round($subtotal - (float)$sale['discount'], 2));
                if ($totalDue > 0) {
                    $insPay = $pdo->prepare("INSERT INTO payment (sale_id, employee_id, payment_date, payment_method, payment_type, amount, reference_no) VALUES (?, ?, ?, ?, 'payment', ?, NULL)");
                    $insPay->execute([$saleId, $user['employee_id'], $now, $method, $totalDue]);
                }
            }
        }

        if ($prevStatus === 'completed' && $nextStatus === 'voided') {
            // Return stock for any deducted sale_items
            $itemStmt = $pdo->prepare('SELECT sale_item_id, variant_id, qty FROM sale_item WHERE sale_id = ? ORDER BY variant_id ASC, sale_item_id ASC');
            $itemStmt->execute([$saleId]);
            $lockVar = $pdo->prepare('SELECT variant_id FROM product_variant WHERE variant_id = ? FOR UPDATE');
            $chkDeducted = $pdo->prepare("SELECT COALESCE(SUM(qty_change), 0) FROM inventory_movement WHERE sale_item_id = ?");
            $insReturn = $pdo->prepare("INSERT INTO inventory_movement (variant_id, employee_id, sale_item_id, movement_date, movement_type, qty_change, remarks) VALUES (?, ?, ?, ?, 'return', ?, ?)");
            foreach ($itemStmt->fetchAll() as $it) {
                $lockVar->execute([(int)$it['variant_id']]);
                $chkDeducted->execute([(int)$it['sale_item_id']]);
                $netMoved = (int)$chkDeducted->fetchColumn();
                if ($netMoved < 0) {
                    $insReturn->execute([
                        (int)$it['variant_id'],
                        $user['employee_id'],
                        (int)$it['sale_item_id'],
                        $now,
                        abs($netMoved),
                        "Voided sale $receiptNo",
                    ]);
                }
            }
        }

        $upd = $pdo->prepare('UPDATE sale SET sale_status = ? WHERE sale_id = ?');
        $upd->execute([$nextStatus, $saleId]);

        if (
            in_array($nextStatus, ['completed', 'voided'], true) &&
            function_exists('xendit_table_exists') &&
            xendit_table_exists()
        ) {
            $closeXendit = $pdo->prepare(
                "UPDATE xendit_payment_session
                 SET session_status = 'CANCELED',
                     failure_reason = COALESCE(failure_reason, ?)
                 WHERE sale_id = ? AND session_status = 'ACTIVE'"
            );
            $closeXendit->execute([
                $nextStatus === 'completed'
                    ? 'Settled manually at counter'
                    : 'Sale was voided',
                $saleId,
            ]);
        }

        record_audit($user, 'sale_status', 'sale', $saleId, "Changed $receiptNo from $prevStatus to $nextStatus", $pdo);
    });

    ok([
        'sale_id' => $saleId,
        'sales' => list_sales(),
        'movements' => list_movements(),
    ] + catalog_snapshot());
}
