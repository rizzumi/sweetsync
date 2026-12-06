<?php
declare(strict_types=1);

/*
 * Sales, Sale Items, Payments, and Branch-Scoped Inventory Deductions.
 *
 * CRITICAL RULES:
 * - Walk-in transactions are always stored with vendor_id = NULL.
 * - Vendors are suppliers and must never be attached to customer sales.
 * - Receipt numbers (`AY-1001`, ...) remain globally unique across all sales
 *   including archived test transactions.
 * - Inventory is deducted ONLY when sale_status === 'completed' within the
 *   sale's exact `branch_id` and matching `is_test_data` flag (`0` for live,
 *   `1` for Xendit Test Mode), with a guard against double deduction.
 * - Live calculations strictly exclude `is_test_data = 1` records.
 */

function hydrate_sales_rows(PDO $pdo, array $salesRows): array {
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
            'branch_id' => isset($sr['branch_id']) && $sr['branch_id'] !== null ? (int)$sr['branch_id'] : null,
            'branch_code' => $sr['branch_code'] ?? null,
            'branch_name' => $sr['branch_name'] ?? null,
            'branch_address' => $sr['branch_address'] ?? null,
            'sale_status' => $sr['sale_status'],
            'subtotal' => from_cents($subtotalCents),
            'discount' => from_cents($discountCents),
            'total_due' => from_cents($totalCents),
            'payment_method' => $primaryMethod,
            'reference_no' => $referenceNo,
            'items' => $items,
            'payments' => $payments,
            'xendit_session' => $xenditSession,
            'is_test_data' => isset($sr['is_test_data']) ? (bool)$sr['is_test_data'] : false,
        ];
    }
    return $out;
}

function list_sales(int $limit = 300, ?int $branchId = null, string $testMode = 'live'): array {
    $pdo = db();
    $hasBranch = branch_feature_ready();
    $hasTestCol = sale_has_test_data_column();
    $safeLimit = max(1, min(1000, $limit));

    $where = [];
    $params = [];
    if ($hasTestCol) {
        if ($testMode === 'only') {
            $where[] = 's.is_test_data = 1';
        } else {
            $where[] = 's.is_test_data = 0';
        }
    }
    if ($hasBranch) {
        if ($branchId !== null) {
            $where[] = 's.branch_id = ?';
            $params[] = $branchId;
        } elseif ($testMode !== 'only') {
            $where[] = 's.branch_id IS NOT NULL';
        }
    }
    $whereSql = $where ? ('WHERE ' . implode(' AND ', $where)) : '';

    $branchCols = $hasBranch ? ', s.branch_id, b.branch_code, b.branch_name, b.address AS branch_address' : '';
    $branchJoin = $hasBranch ? 'LEFT JOIN branch b ON b.branch_id = s.branch_id' : '';
    $testCol = $hasTestCol ? ', s.is_test_data' : '';

    $sql = "SELECT s.sale_id, s.receipt_no, s.sale_date, s.employee_id, e.full_name AS employee_name,
                   s.sale_status, s.discount$branchCols$testCol
            FROM sale s
            JOIN employee e ON e.employee_id = s.employee_id
            $branchJoin
            $whereSql
            ORDER BY s.sale_date DESC, s.sale_id DESC
            LIMIT $safeLimit";

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    return hydrate_sales_rows($pdo, $stmt->fetchAll());
}

/** Fetches a single hydrated sale regardless of live/test status (used for verified Xendit receipt return). */
function find_sale_by_id(int $saleId): ?array {
    $pdo = db();
    $hasBranch = branch_feature_ready();
    $hasTestCol = sale_has_test_data_column();
    $branchCols = $hasBranch ? ', s.branch_id, b.branch_code, b.branch_name, b.address AS branch_address' : '';
    $branchJoin = $hasBranch ? 'LEFT JOIN branch b ON b.branch_id = s.branch_id' : '';
    $testCol = $hasTestCol ? ', s.is_test_data' : '';

    $sql = "SELECT s.sale_id, s.receipt_no, s.sale_date, s.employee_id, e.full_name AS employee_name,
                   s.sale_status, s.discount$branchCols$testCol
            FROM sale s
            JOIN employee e ON e.employee_id = s.employee_id
            $branchJoin
            WHERE s.sale_id = ? LIMIT 1";
    $stmt = $pdo->prepare($sql);
    $stmt->execute([$saleId]);
    $row = $stmt->fetch();
    if (!$row) return null;
    $hydrated = hydrate_sales_rows($pdo, [$row]);
    return $hydrated[0] ?? null;
}

function handle_sales(): never {
    $user = requireUser();
    $testMode = resolve_test_data_mode($user, $_GET['test_data'] ?? 'live', false);
    $branchId = resolve_read_branch_id($user, $_GET['branch_id'] ?? null);
    ok(['sales' => list_sales(300, $branchId, $testMode)]);
}

/**
 * Generates globally unique receipt numbers (`AY-1001`, ...), intentionally scanning
 * ALL sales (including archived `is_test_data = 1` rows) so numbers never collide.
 */
function next_receipt_no(PDO $pdo): string {
    $row = $pdo->query("SELECT receipt_no FROM sale WHERE receipt_no REGEXP '^AY-[0-9]+$' ORDER BY CAST(SUBSTRING(receipt_no, 4) AS UNSIGNED) DESC LIMIT 1 FOR UPDATE")->fetch();
    $lastNum = $row ? (int)substr($row['receipt_no'], 3) : 1000;
    return 'AY-' . ($lastNum + 1);
}

/**
 * Ensures inventory is deducted for all items of a completed sale exactly once,
 * strictly within `$branchId` and explicitly writing `$isTestData` matching the sale.
 */
function deduct_sale_inventory(
    PDO $pdo,
    int $saleId,
    int $employeeId,
    string $receiptNo,
    bool $allowOverride,
    ?int $branchId = null,
    bool $isTestData = false
): void {
    $hasBranch = branch_feature_ready();
    $hasTestCol = movement_has_test_data_column();
    if ($hasBranch && ($branchId === null || $branchId < 1)) {
        fail('Cannot deduct inventory for a transaction without an assigned branch.', 409);
    }

    $stmt = $pdo->prepare('SELECT sale_item_id, variant_id, qty FROM sale_item WHERE sale_id = ? ORDER BY variant_id ASC, sale_item_id ASC');
    $stmt->execute([$saleId]);
    $items = $stmt->fetchAll();

    $lockVar = $pdo->prepare('SELECT variant_id FROM product_variant WHERE variant_id = ? FOR UPDATE');
    $chkMove = $pdo->prepare("SELECT COUNT(*) FROM inventory_movement WHERE sale_item_id = ? AND movement_type = 'sale'");

    $chkWhere = ['variant_id = ?'];
    if ($hasBranch) $chkWhere[] = 'branch_id = ?';
    if ($hasTestCol) $chkWhere[] = 'is_test_data = 0';
    $chkStock = $pdo->prepare('SELECT COALESCE(SUM(qty_change), 0) FROM inventory_movement WHERE ' . implode(' AND ', $chkWhere));

    if ($hasBranch && $hasTestCol) {
        $insMove = $pdo->prepare("INSERT INTO inventory_movement (variant_id, employee_id, branch_id, sale_item_id, movement_date, movement_type, qty_change, remarks, is_test_data) VALUES (?, ?, ?, ?, ?, 'sale', ?, ?, ?)");
    } elseif ($hasBranch) {
        $insMove = $pdo->prepare("INSERT INTO inventory_movement (variant_id, employee_id, branch_id, sale_item_id, movement_date, movement_type, qty_change, remarks) VALUES (?, ?, ?, ?, ?, 'sale', ?, ?)");
    } else {
        $insMove = $pdo->prepare("INSERT INTO inventory_movement (variant_id, employee_id, sale_item_id, movement_date, movement_type, qty_change, remarks) VALUES (?, ?, ?, ?, 'sale', ?, ?)");
    }

    $testFlag = $isTestData ? 1 : 0;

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
            $chkParams = [$variantId];
            if ($hasBranch) $chkParams[] = $branchId;
            $chkStock->execute($chkParams);
            $stock = (int)$chkStock->fetchColumn();
            if ($stock < $qty) {
                fail("Insufficient stock for variant #$variantId in the selected branch (on hand: $stock, required: $qty).");
            }
        }

        $now = now_sql();
        if ($hasBranch && $hasTestCol) {
            $insMove->execute([
                $variantId,
                $employeeId,
                $branchId,
                $saleItemId,
                $now,
                -$qty,
                "Sale $receiptNo",
                $testFlag,
            ]);
        } elseif ($hasBranch) {
            $insMove->execute([
                $variantId,
                $employeeId,
                $branchId,
                $saleItemId,
                $now,
                -$qty,
                "Sale $receiptNo",
            ]);
        } else {
            $insMove->execute([
                $variantId,
                $employeeId,
                $saleItemId,
                $now,
                -$qty,
                "Sale $receiptNo",
            ]);
        }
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

    $hasBranch = branch_feature_ready();
    $hasTestCol = sale_has_test_data_column();
    $branchId = resolve_write_branch_id($user, $in['branch_id'] ?? null);
    $branchInfo = $branchId ? find_branch($branchId, true) : null;
    $viewBranchId = $user['role'] === 'owner'
        ? resolve_read_branch_id($user, $in['view_branch_id'] ?? $_GET['branch_id'] ?? $branchId)
        : $branchId;

    try {
        $result = tx(function (PDO $pdo) use ($user, $rawItems, $status, $method, $discount, $referenceNo, $allowOverride, $hasBranch, $hasTestCol, $branchId, $branchInfo) {
        $receiptNo = next_receipt_no($pdo);
        $now = now_sql();

        if ($hasBranch && $hasTestCol) {
            $insSale = $pdo->prepare('INSERT INTO sale (receipt_no, sale_date, vendor_id, employee_id, branch_id, sale_status, discount, is_test_data) VALUES (?, ?, NULL, ?, ?, ?, ?, 0)');
            $insSale->execute([$receiptNo, $now, $user['employee_id'], $branchId, $status, $discount]);
        } elseif ($hasBranch) {
            $insSale = $pdo->prepare('INSERT INTO sale (receipt_no, sale_date, vendor_id, employee_id, branch_id, sale_status, discount) VALUES (?, ?, NULL, ?, ?, ?, ?)');
            $insSale->execute([$receiptNo, $now, $user['employee_id'], $branchId, $status, $discount]);
        } else {
            $insSale = $pdo->prepare('INSERT INTO sale (receipt_no, sale_date, vendor_id, employee_id, sale_status, discount) VALUES (?, ?, NULL, ?, ?, ?)');
            $insSale->execute([$receiptNo, $now, $user['employee_id'], $status, $discount]);
        }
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
            $unitPrice = (float)$v['price'];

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
            deduct_sale_inventory($pdo, $saleId, $user['employee_id'], $receiptNo, $allowOverride, $branchId, false);
        }

        $branchTag = $branchInfo ? " [{$branchInfo['branch_code']}]" : '';
        record_audit(
            $user,
            'sale_create',
            'sale',
            $saleId,
            "Recorded $status sale $receiptNo{$branchTag} ($itemCount pcs, PHP " . number_format($totalDue, 2) . ", $method)",
            $pdo,
            $branchId
        );

        return $saleId;
        });
    } catch (PDOException $e) {
        if (is_duplicate($e)) {
            fail('Receipt number conflict from a simultaneous checkout. Please submit again.', 409);
        }
        throw $e;
    }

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
        'sales' => list_sales(300, $viewBranchId, 'live'),
        'movements' => list_movements(300, $viewBranchId, 'live'),
    ] + catalog_snapshot($viewBranchId, $user['role'] === 'owner'), 201);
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

    $hasBranch = branch_feature_ready();
    $hasSaleTestCol = sale_has_test_data_column();
    $hasMoveTestCol = movement_has_test_data_column();
    $allowOverride = !empty($in['allow_override']) && $user['role'] === 'owner';
    $viewBranchId = resolve_read_branch_id($user, $in['view_branch_id'] ?? $_GET['branch_id'] ?? null);

    tx(function (PDO $pdo) use ($user, $saleId, $nextStatus, $method, $hasBranch, $hasSaleTestCol, $hasMoveTestCol, $allowOverride) {
        $selectCols = 'sale_id, receipt_no, sale_status, discount'
            . ($hasBranch ? ', branch_id' : '')
            . ($hasSaleTestCol ? ', is_test_data' : '');
        $stmt = $pdo->prepare("SELECT $selectCols FROM sale WHERE sale_id = ? FOR UPDATE");
        $stmt->execute([$saleId]);
        $sale = $stmt->fetch();
        if (!$sale) fail('Sale not found.', 404);

        $saleBranchId = ($hasBranch && isset($sale['branch_id']) && $sale['branch_id'] !== null)
            ? (int)$sale['branch_id']
            : null;
        assert_record_branch_access($user, $saleBranchId);

        if ($hasSaleTestCol && (int)$sale['is_test_data'] === 1) {
            fail('Archived and test transactions are read-only and cannot modify live sales or inventory.', 409);
        }

        if ($hasBranch && $saleBranchId === null) {
            fail('This transaction has no assigned branch and cannot modify live branch inventory.', 409);
        }

        $prevStatus = $sale['sale_status'];
        if ($prevStatus === $nextStatus) return;

        if ($prevStatus === 'voided') {
            fail('Voided sales are final and cannot be reopened.', 409);
        }
        if ($prevStatus === 'completed' && $nextStatus === 'draft') {
            fail('Completed sales cannot be reverted to draft. Void the sale instead.', 409);
        }

        $receiptNo = $sale['receipt_no'];
        $now = now_sql();

        if ($nextStatus === 'completed' && $prevStatus !== 'completed') {
            deduct_sale_inventory($pdo, $saleId, $user['employee_id'], $receiptNo, $allowOverride, $saleBranchId, false);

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
            // Return stock for any deducted sale_items strictly within $saleBranchId
            $itemStmt = $pdo->prepare('SELECT sale_item_id, variant_id, qty FROM sale_item WHERE sale_id = ? ORDER BY variant_id ASC, sale_item_id ASC');
            $itemStmt->execute([$saleId]);
            $lockVar = $pdo->prepare('SELECT variant_id FROM product_variant WHERE variant_id = ? FOR UPDATE');
            $deductWhere = ['sale_item_id = ?'];
            if ($hasBranch) $deductWhere[] = 'branch_id = ?';
            if ($hasMoveTestCol) $deductWhere[] = 'is_test_data = 0';
            $chkDeducted = $pdo->prepare('SELECT COALESCE(SUM(qty_change), 0) FROM inventory_movement WHERE ' . implode(' AND ', $deductWhere));

            if ($hasBranch && $hasMoveTestCol) {
                $insReturn = $pdo->prepare("INSERT INTO inventory_movement (variant_id, employee_id, branch_id, sale_item_id, movement_date, movement_type, qty_change, remarks, is_test_data) VALUES (?, ?, ?, ?, ?, 'return', ?, ?, 0)");
            } elseif ($hasBranch) {
                $insReturn = $pdo->prepare("INSERT INTO inventory_movement (variant_id, employee_id, branch_id, sale_item_id, movement_date, movement_type, qty_change, remarks) VALUES (?, ?, ?, ?, ?, 'return', ?, ?)");
            } else {
                $insReturn = $pdo->prepare("INSERT INTO inventory_movement (variant_id, employee_id, sale_item_id, movement_date, movement_type, qty_change, remarks) VALUES (?, ?, ?, ?, 'return', ?, ?)");
            }

            foreach ($itemStmt->fetchAll() as $it) {
                $lockVar->execute([(int)$it['variant_id']]);
                $deductParams = $hasBranch ? [(int)$it['sale_item_id'], $saleBranchId] : [(int)$it['sale_item_id']];
                $chkDeducted->execute($deductParams);
                $netMoved = (int)$chkDeducted->fetchColumn();
                if ($netMoved < 0) {
                    if ($hasBranch && $hasMoveTestCol) {
                        $insReturn->execute([
                            (int)$it['variant_id'],
                            $user['employee_id'],
                            $saleBranchId,
                            (int)$it['sale_item_id'],
                            $now,
                            abs($netMoved),
                            "Voided sale $receiptNo",
                        ]);
                    } elseif ($hasBranch) {
                        $insReturn->execute([
                            (int)$it['variant_id'],
                            $user['employee_id'],
                            $saleBranchId,
                            (int)$it['sale_item_id'],
                            $now,
                            abs($netMoved),
                            "Voided sale $receiptNo",
                        ]);
                    } else {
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

        record_audit($user, 'sale_status', 'sale', $saleId, "Changed $receiptNo from $prevStatus to $nextStatus", $pdo, $saleBranchId);
    });

    ok([
        'sale_id' => $saleId,
        'sales' => list_sales(300, $viewBranchId, 'live'),
        'movements' => list_movements(300, $viewBranchId, 'live'),
    ] + catalog_snapshot($viewBranchId, $user['role'] === 'owner'));
}
