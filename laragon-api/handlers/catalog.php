<?php
declare(strict_types=1);

/*
 * Catalog (Categories, Products, Product Variants), Product & Variant Photo Uploads,
 * and Inventory Movements.
 *
 * CRITICAL DATABASE RULES:
 * - Current stock is ALWAYS calculated from SUM(inventory_movement.qty_change).
 * - Never store or duplicate stock quantity in product_variant.
 * - Every inventory change is recorded as an inventory_movement row.
 * - Product and Variant photos are stored as validated image files on disk / mounted volume,
 *   and ONLY the URL/path is persisted in product.photo_url and product_variant.photo_url
 *   (never Base64 or binary blobs).
 */

const MAX_PRODUCT_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB

/** Checks whether product.photo_url column exists in the current MySQL schema. */
function product_has_photo_column(): bool {
    static $hasColumn = null;
    if (is_bool($hasColumn)) return $hasColumn;
    $stmt = db()->prepare(
        'SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?'
    );
    $stmt->execute(['product', 'photo_url']);
    $hasColumn = ((int)$stmt->fetchColumn()) > 0;
    return $hasColumn;
}

/** Checks whether product_variant.photo_url column exists in the current MySQL schema. */
function variant_has_photo_column(): bool {
    static $hasColumn = null;
    if (is_bool($hasColumn)) return $hasColumn;
    $stmt = db()->prepare(
        'SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?'
    );
    $stmt->execute(['product_variant', 'photo_url']);
    $hasColumn = ((int)$stmt->fetchColumn()) > 0;
    return $hasColumn;
}

/** Ensures product.photo_url exists before writing a product photo URL. */
function require_product_photo_column(): void {
    if (!product_has_photo_column()) {
        fail(
            'The MySQL product table is missing the photo_url column. Run the SQL migration: ALTER TABLE product ADD COLUMN photo_url VARCHAR(500) NULL DEFAULT NULL AFTER description;',
            500
        );
    }
}

/** Ensures product_variant.photo_url exists before writing a variant photo URL. */
function require_variant_photo_column(): void {
    if (!variant_has_photo_column()) {
        fail(
            'The MySQL product_variant table is missing the photo_url column. Run the SQL migration: ALTER TABLE product_variant ADD COLUMN photo_url VARCHAR(500) NULL DEFAULT NULL AFTER is_active;',
            500
        );
    }
}

/** Directory where uploaded product & variant images are stored. Supports UPLOAD_DIR env var for Railway Volumes. */
function product_uploads_dir(): string {
    $base = env_or('UPLOAD_DIR', __DIR__ . '/../uploads/products');
    if (!is_dir($base)) {
        if (!mkdir($base, 0755, true) && !is_dir($base)) {
            fail('Server could not create the product uploads directory.', 500);
        }
    }
    $htaccess = rtrim($base, '/\\') . '/.htaccess';
    if (!is_file($htaccess)) {
        @file_put_contents(
            $htaccess,
            "Options -Indexes -ExecCGI\nRemoveHandler .php .phtml .php3 .php4 .php5 .php7 .php8 .phar\nphp_flag engine off\n"
        );
    }
    return rtrim($base, '/\\');
}

/** Public URL base for uploaded product & variant photos. */
function product_uploads_base_url(): string {
    $custom = env_or('UPLOAD_BASE_URL', '');
    if ($custom !== '') return rtrim($custom, '/');
    $forwardedProto = strtolower(trim(explode(',', (string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? ''))[0]));
    $scheme = ((!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || $forwardedProto === 'https') ? 'https' : 'http';
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    $scriptDir = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/sweetsync-api/api.php')), '/');
    return $scheme . '://' . $host . $scriptDir . '/uploads/products';
}

/**
 * Deletes a local product or variant photo file ONLY if it matches the expected
 * prefix + entity ID + 16-hex token pattern inside our uploads/products folder.
 */
function delete_local_catalog_photo(?string $url, string $expectedPrefix, int $entityId): void {
    if ($url === null || $url === '') return;
    $path = parse_url($url, PHP_URL_PATH);
    if (!is_string($path) || $path === '') return;
    $filename = basename($path);
    $pattern = sprintf('/^%s-%d-[a-f0-9]{16}\.(jpg|png|webp)$/', preg_quote($expectedPrefix, '/'), $entityId);
    if (!preg_match($pattern, $filename)) return;
    $fullPath = product_uploads_dir() . DIRECTORY_SEPARATOR . $filename;
    if (is_file($fullPath)) {
        @unlink($fullPath);
    }
}

/**
 * Validates an uploaded image from $_FILES['photo'] and moves it to uploads/products/
 * under a unique filename `{prefix}-{id}-{16hex}.{ext}`. Returns [$destPath, $publicUrl].
 */
function store_validated_catalog_image(string $prefix, int $entityId): array {
    if (empty($_FILES['photo']) || !is_array($_FILES['photo'])) {
        fail('Select an image file (JPG, PNG, or WebP) to upload.');
    }

    $file = $_FILES['photo'];
    $errCode = (int)($file['error'] ?? UPLOAD_ERR_NO_FILE);
    if ($errCode === UPLOAD_ERR_INI_SIZE || $errCode === UPLOAD_ERR_FORM_SIZE) {
        fail('Image file is too large. Maximum allowed size is 2 MB.');
    }
    if ($errCode !== UPLOAD_ERR_OK) {
        fail('File upload failed (error code ' . $errCode . ').');
    }

    $tmpPath = (string)($file['tmp_name'] ?? '');
    if ($tmpPath === '' || !is_uploaded_file($tmpPath)) {
        fail('Invalid upload payload.');
    }

    $size = (int)($file['size'] ?? 0);
    if ($size <= 0) fail('Uploaded image file is empty.');
    if ($size > MAX_PRODUCT_PHOTO_BYTES) {
        fail('Image file exceeds the 2 MB size limit.');
    }

    // Validate real file content using finfo and getimagesize (never trust client filename/MIME)
    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $realMime = (string)$finfo->file($tmpPath);
    $allowedMimes = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/webp' => 'webp',
    ];
    if (!isset($allowedMimes[$realMime])) {
        fail('Unsupported image format. Only JPG, PNG, and WebP images are allowed.');
    }

    $imgInfo = @getimagesize($tmpPath);
    if ($imgInfo === false || (int)$imgInfo[0] < 1 || (int)$imgInfo[1] < 1) {
        fail('Uploaded file is not a valid image.');
    }
    if ((int)$imgInfo[0] > 4096 || (int)$imgInfo[1] > 4096) {
        fail('Image dimensions are too large (maximum 4096 × 4096 px).');
    }

    $ext = $allowedMimes[$realMime];
    $filename = sprintf('%s-%d-%s.%s', $prefix, $entityId, bin2hex(random_bytes(8)), $ext);
    $destDir = product_uploads_dir();
    $destPath = $destDir . DIRECTORY_SEPARATOR . $filename;

    if (!move_uploaded_file($tmpPath, $destPath)) {
        fail('Server could not save the uploaded photo.', 500);
    }
    @chmod($destPath, 0644);

    $photoUrl = product_uploads_base_url() . '/' . $filename;
    return [$destPath, $photoUrl];
}

function catalog_snapshot(): array {
    $pdo = db();
    $catRows = $pdo->query('SELECT category_id, category_code, category_name FROM category ORDER BY category_id')->fetchAll();
    $categories = array_map(fn($r) => [
        'category_id' => (int)$r['category_id'],
        'category_code' => $r['category_code'],
        'category_name' => $r['category_name'],
    ], $catRows);

    $hasProdPhotoCol = product_has_photo_column();
    $prodPhotoSelect = $hasProdPhotoCol ? 'p.photo_url' : 'NULL AS photo_url';
    $prodRows = $pdo->query(
        "SELECT p.product_id, p.product_code, p.product_name, p.category_id, c.category_code, c.category_name, p.description, $prodPhotoSelect
         FROM product p
         JOIN category c ON c.category_id = p.category_id
         ORDER BY p.product_id"
    )->fetchAll();
    $products = array_map(fn($r) => [
        'product_id' => (int)$r['product_id'],
        'product_code' => $r['product_code'],
        'product_name' => $r['product_name'],
        'category_id' => (int)$r['category_id'],
        'category_code' => $r['category_code'],
        'category_name' => $r['category_name'],
        'description' => $r['description'],
        'photo_url' => $r['photo_url'] !== null && $r['photo_url'] !== '' ? (string)$r['photo_url'] : null,
        'version_token' => row_version_token([
            $r['product_code'],
            $r['product_name'],
            (int)$r['category_id'],
            $r['description'],
        ]),
    ], $prodRows);

    $hasVarPhotoCol = variant_has_photo_column();
    $varPhotoSelect = $hasVarPhotoCol ? 'pv.photo_url' : 'NULL AS photo_url';
    $varPhotoGroup = $hasVarPhotoCol ? ', pv.photo_url' : '';
    $varSql = "SELECT pv.variant_id, pv.product_id, p.product_code, p.product_name, p.category_id, c.category_name,
                      pv.sku, pv.variant_name, pv.price, pv.is_active, $varPhotoSelect,
                      COALESCE(SUM(im.qty_change), 0) AS stock_qty,
                      COUNT(im.movement_id) AS movement_count
               FROM product_variant pv
               JOIN product p ON p.product_id = pv.product_id
               JOIN category c ON c.category_id = p.category_id
               LEFT JOIN inventory_movement im ON im.variant_id = pv.variant_id
               GROUP BY pv.variant_id, pv.product_id, p.product_code, p.product_name, p.category_id, c.category_name, pv.sku, pv.variant_name, pv.price, pv.is_active$varPhotoGroup
               ORDER BY p.product_id, pv.variant_id";
    $varRows = $pdo->query($varSql)->fetchAll();
    $variants = array_map(fn($r) => [
        'variant_id' => (int)$r['variant_id'],
        'product_id' => (int)$r['product_id'],
        'product_code' => $r['product_code'],
        'product_name' => $r['product_name'],
        'category_id' => (int)$r['category_id'],
        'category_name' => $r['category_name'],
        'sku' => $r['sku'],
        'variant_name' => $r['variant_name'],
        'price' => $r['price'] !== null ? (float)$r['price'] : null,
        'is_active' => (bool)$r['is_active'],
        'photo_url' => $r['photo_url'] !== null && $r['photo_url'] !== '' ? (string)$r['photo_url'] : null,
        'stock_qty' => (int)$r['stock_qty'],
        'movement_count' => (int)$r['movement_count'],
        'version_token' => row_version_token([
            (int)$r['product_id'],
            $r['sku'],
            $r['variant_name'],
            $r['price'] !== null ? number_format((float)$r['price'], 2, '.', '') : null,
            (bool)$r['is_active'],
        ]),
    ], $varRows);

    return [
        'categories' => $categories,
        'products' => $products,
        'variants' => $variants,
    ];
}

function handle_catalog(): never {
    requireUser();
    ok(catalog_snapshot());
}

function handle_product_save(): never {
    $actor = requireOwner();
    $in = body();
    $id = isset($in['product_id']) && $in['product_id'] !== null ? int_value($in['product_id']) : null;
    $code = str_field($in, 'product_code', 15, true, 'Product code');
    $name = str_field($in, 'product_name', 100, true, 'Product name');
    $catId = int_value($in['category_id'] ?? null);
    if (!$catId || $catId < 1) fail('Select a valid category.');
    $desc = str_field($in, 'description', 255, false, 'Description');
    $expectedVersion = str_field($in, 'expected_version', 32, false, 'Version token');

    try {
        $savedId = tx(function (PDO $pdo) use ($actor, $id, $code, $name, $catId, $desc, $expectedVersion) {
            $chk = $pdo->prepare('SELECT category_id FROM category WHERE category_id = ?');
            $chk->execute([$catId]);
            if (!$chk->fetchColumn()) fail('Selected category does not exist.');

            if ($id) {
                $lock = $pdo->prepare('SELECT product_id, product_code, product_name, category_id, description FROM product WHERE product_id = ? FOR UPDATE');
                $lock->execute([$id]);
                $existing = $lock->fetch();
                if (!$existing) fail('Product not found.', 404);
                $currentVersion = row_version_token([
                    $existing['product_code'],
                    $existing['product_name'],
                    (int)$existing['category_id'],
                    $existing['description'],
                ]);
                if ($expectedVersion !== null && $currentVersion !== $expectedVersion) {
                    fail('This product was modified by another user while you were editing. Refresh and reopen to avoid overwriting their changes.', 409);
                }
                $stmt = $pdo->prepare('UPDATE product SET product_code = ?, product_name = ?, category_id = ?, description = ? WHERE product_id = ?');
                $stmt->execute([$code, $name, $catId, $desc, $id]);
                record_audit($actor, 'product_update', 'product', $id, "Updated product $code ($name)", $pdo);
                return $id;
            } else {
                $stmt = $pdo->prepare('INSERT INTO product (product_code, product_name, category_id, description) VALUES (?, ?, ?, ?)');
                $stmt->execute([$code, $name, $catId, $desc]);
                $newId = (int)$pdo->lastInsertId();
                record_audit($actor, 'product_create', 'product', $newId, "Created product $code ($name)", $pdo);
                return $newId;
            }
        });
    } catch (PDOException $e) {
        if (is_duplicate($e)) fail('Product code or product name is already in use.', 409);
        throw $e;
    }

    ok(['product_id' => $savedId] + catalog_snapshot());
}

/**
 * Handles multipart/form-data upload of a main product photo (JPG, PNG, WebP up to 2 MB).
 * Owner-authorized: validates real MIME type and image dimensions on the server, stores the
 * image file in persistent storage, and saves only the public URL in product.photo_url.
 */
function handle_product_photo_upload(): never {
    $actor = requireOwner();
    require_product_photo_column();

    $productId = int_value($_POST['product_id'] ?? null);
    if (!$productId || $productId < 1) fail('Invalid product ID for photo upload.');

    $pdo = db();
    $chk = $pdo->prepare('SELECT product_id, product_code, product_name, photo_url FROM product WHERE product_id = ? LIMIT 1');
    $chk->execute([$productId]);
    $existingProduct = $chk->fetch();
    if (!$existingProduct) fail('Product not found.', 404);

    [$destPath, $photoUrl] = store_validated_catalog_image('prod', $productId);

    try {
        $upd = $pdo->prepare('UPDATE product SET photo_url = ? WHERE product_id = ?');
        $upd->execute([$photoUrl, $productId]);
    } catch (Throwable $e) {
        @unlink($destPath);
        throw $e;
    }

    if (!empty($existingProduct['photo_url'])) {
        delete_local_catalog_photo((string)$existingProduct['photo_url'], 'prod', $productId);
    }

    record_audit($actor, 'product_photo_upload', 'product', $productId, "Uploaded photo for {$existingProduct['product_code']} ({$existingProduct['product_name']})", $pdo);

    ok([
        'product_id' => $productId,
        'photo_url' => $photoUrl,
    ] + catalog_snapshot());
}

/** Removes a main product's photo from MySQL and deletes the local image file. */
function handle_product_photo_delete(): never {
    $actor = requireOwner();
    require_product_photo_column();

    $productId = int_value(body()['product_id'] ?? null);
    if (!$productId || $productId < 1) fail('Invalid product ID.');

    $pdo = db();
    $chk = $pdo->prepare('SELECT product_id, product_code, product_name, photo_url FROM product WHERE product_id = ? LIMIT 1');
    $chk->execute([$productId]);
    $existingProduct = $chk->fetch();
    if (!$existingProduct) fail('Product not found.', 404);

    $upd = $pdo->prepare('UPDATE product SET photo_url = NULL WHERE product_id = ?');
    $upd->execute([$productId]);

    if (!empty($existingProduct['photo_url'])) {
        delete_local_catalog_photo((string)$existingProduct['photo_url'], 'prod', $productId);
    }

    record_audit($actor, 'product_photo_delete', 'product', $productId, "Removed photo for {$existingProduct['product_code']} ({$existingProduct['product_name']})", $pdo);

    ok([
        'product_id' => $productId,
        'photo_url' => null,
    ] + catalog_snapshot());
}

/**
 * Handles multipart/form-data upload of a specific variant / SKU photo (JPG, PNG, WebP up to 2 MB).
 * Owner-authorized: associates the uploaded file strictly with variant_id (`var-{variant_id}-{16hex}.{ext}`)
 * and saves only the public URL in product_variant.photo_url.
 */
function handle_variant_photo_upload(): never {
    $actor = requireOwner();
    require_variant_photo_column();

    $variantId = int_value($_POST['variant_id'] ?? null);
    if (!$variantId || $variantId < 1) fail('Invalid variant ID for photo upload.');

    $pdo = db();
    $chk = $pdo->prepare('SELECT variant_id, sku, variant_name, photo_url FROM product_variant WHERE variant_id = ? LIMIT 1');
    $chk->execute([$variantId]);
    $existingVariant = $chk->fetch();
    if (!$existingVariant) fail('Product variant not found.', 404);

    [$destPath, $photoUrl] = store_validated_catalog_image('var', $variantId);

    try {
        $upd = $pdo->prepare('UPDATE product_variant SET photo_url = ? WHERE variant_id = ?');
        $upd->execute([$photoUrl, $variantId]);
    } catch (Throwable $e) {
        @unlink($destPath);
        throw $e;
    }

    if (!empty($existingVariant['photo_url'])) {
        delete_local_catalog_photo((string)$existingVariant['photo_url'], 'var', $variantId);
    }

    record_audit($actor, 'variant_photo_upload', 'product_variant', $variantId, "Uploaded photo for SKU {$existingVariant['sku']} ({$existingVariant['variant_name']})", $pdo);

    ok([
        'variant_id' => $variantId,
        'photo_url' => $photoUrl,
    ] + catalog_snapshot());
}

/** Removes a specific variant's photo from MySQL and deletes its local image file. */
function handle_variant_photo_delete(): never {
    $actor = requireOwner();
    require_variant_photo_column();

    $variantId = int_value(body()['variant_id'] ?? null);
    if (!$variantId || $variantId < 1) fail('Invalid variant ID.');

    $pdo = db();
    $chk = $pdo->prepare('SELECT variant_id, sku, variant_name, photo_url FROM product_variant WHERE variant_id = ? LIMIT 1');
    $chk->execute([$variantId]);
    $existingVariant = $chk->fetch();
    if (!$existingVariant) fail('Product variant not found.', 404);

    $upd = $pdo->prepare('UPDATE product_variant SET photo_url = NULL WHERE variant_id = ?');
    $upd->execute([$variantId]);

    if (!empty($existingVariant['photo_url'])) {
        delete_local_catalog_photo((string)$existingVariant['photo_url'], 'var', $variantId);
    }

    record_audit($actor, 'variant_photo_delete', 'product_variant', $variantId, "Removed photo for SKU {$existingVariant['sku']} ({$existingVariant['variant_name']})", $pdo);

    ok([
        'variant_id' => $variantId,
        'photo_url' => null,
    ] + catalog_snapshot());
}

function handle_variant_save(): never {
    $actor = requireOwner();
    $in = body();
    $id = isset($in['variant_id']) && $in['variant_id'] !== null ? int_value($in['variant_id']) : null;
    $productId = int_value($in['product_id'] ?? null);
    if (!$productId || $productId < 1) fail('Select a valid parent product.');
    $sku = str_field($in, 'sku', 20, true, 'SKU');
    $variantName = str_field($in, 'variant_name', 100, true, 'Variant name');
    $isActive = !empty($in['is_active']) ? 1 : 0;
    $expectedVersion = str_field($in, 'expected_version', 32, false, 'Version token');

    $rawPrice = $in['price'] ?? null;
    $price = ($rawPrice === null || $rawPrice === '') ? null : round((float)$rawPrice, 2);
    if ($price !== null && $price <= 0) fail('Selling price must be greater than zero.');
    if ($isActive === 1 && $price === null) fail('Active variants must have a selling price.');

    try {
        $savedId = tx(function (PDO $pdo) use ($actor, $id, $productId, $sku, $variantName, $price, $isActive, $expectedVersion) {
            $pChk = $pdo->prepare('SELECT product_id FROM product WHERE product_id = ?');
            $pChk->execute([$productId]);
            if (!$pChk->fetchColumn()) fail('Selected parent product does not exist.');

            if ($id) {
                $lock = $pdo->prepare('SELECT variant_id, product_id, sku, variant_name, price, is_active FROM product_variant WHERE variant_id = ? FOR UPDATE');
                $lock->execute([$id]);
                $existing = $lock->fetch();
                if (!$existing) fail('Product variant not found.', 404);
                $currentVersion = row_version_token([
                    (int)$existing['product_id'],
                    $existing['sku'],
                    $existing['variant_name'],
                    $existing['price'] !== null ? number_format((float)$existing['price'], 2, '.', '') : null,
                    (bool)$existing['is_active'],
                ]);
                if ($expectedVersion !== null && $currentVersion !== $expectedVersion) {
                    fail('This variant was modified by another user while you were editing. Refresh and reopen to avoid overwriting their changes.', 409);
                }
                $stmt = $pdo->prepare('UPDATE product_variant SET product_id = ?, sku = ?, variant_name = ?, price = ?, is_active = ? WHERE variant_id = ?');
                $stmt->execute([$productId, $sku, $variantName, $price, $isActive, $id]);
                record_audit($actor, 'variant_update', 'product_variant', $id, "Updated SKU $sku ($variantName)", $pdo);
                return $id;
            } else {
                $stmt = $pdo->prepare('INSERT INTO product_variant (product_id, sku, variant_name, price, is_active) VALUES (?, ?, ?, ?, ?)');
                $stmt->execute([$productId, $sku, $variantName, $price, $isActive]);
                $newId = (int)$pdo->lastInsertId();
                record_audit($actor, 'variant_create', 'product_variant', $newId, "Created SKU $sku ($variantName)", $pdo);
                return $newId;
            }
        });
    } catch (PDOException $e) {
        if (is_duplicate($e)) fail('SKU or variant name already exists for this product.', 409);
        throw $e;
    }

    ok(['variant_id' => $savedId] + catalog_snapshot());
}

function handle_variant_toggle(): never {
    $actor = requireOwner();
    $in = body();
    $id = int_value($in['variant_id'] ?? null);
    if (!$id || $id < 1) fail('Invalid variant.');
    $isActive = !empty($in['is_active']) ? 1 : 0;

    tx(function (PDO $pdo) use ($actor, $id, $isActive) {
        $row = $pdo->prepare('SELECT variant_id, sku, variant_name, price FROM product_variant WHERE variant_id = ? FOR UPDATE');
        $row->execute([$id]);
        $v = $row->fetch();
        if (!$v) fail('Product variant not found.', 404);
        if ($isActive === 1 && $v['price'] === null) {
            fail('Set a selling price before activating this variant.');
        }

        $stmt = $pdo->prepare('UPDATE product_variant SET is_active = ? WHERE variant_id = ?');
        $stmt->execute([$isActive, $id]);
        $verb = $isActive === 1 ? 'Activated' : 'Archived';
        record_audit($actor, 'variant_toggle', 'product_variant', $id, "$verb SKU {$v['sku']} ({$v['variant_name']})", $pdo);
    });

    ok(['variant_id' => $id] + catalog_snapshot());
}

function list_movements(int $limit = 300): array {
    $sql = 'SELECT im.movement_id, im.variant_id, pv.sku, pv.variant_name, p.product_id, p.product_name,
                   im.employee_id, e.full_name AS employee_name, im.sale_item_id,
                   im.movement_date, im.movement_type, im.qty_change, im.remarks
            FROM inventory_movement im
            JOIN product_variant pv ON pv.variant_id = im.variant_id
            JOIN product p ON p.product_id = pv.product_id
            JOIN employee e ON e.employee_id = im.employee_id
            ORDER BY im.movement_date DESC, im.movement_id DESC
            LIMIT ' . max(1, min(1000, $limit));
    $rows = db()->query($sql)->fetchAll();
    return array_map(fn($r) => [
        'movement_id' => (int)$r['movement_id'],
        'variant_id' => (int)$r['variant_id'],
        'sku' => $r['sku'],
        'variant_name' => $r['variant_name'],
        'product_id' => (int)$r['product_id'],
        'product_name' => $r['product_name'],
        'employee_id' => (int)$r['employee_id'],
        'employee_name' => $r['employee_name'],
        'sale_item_id' => $r['sale_item_id'] !== null ? (int)$r['sale_item_id'] : null,
        'movement_date' => $r['movement_date'],
        'movement_type' => $r['movement_type'],
        'qty_change' => (int)$r['qty_change'],
        'remarks' => $r['remarks'],
    ], $rows);
}

function handle_movements(): never {
    requireUser();
    ok(['movements' => list_movements()]);
}

function handle_movement_create(): never {
    $user = requireUser();
    $in = body();
    $variantId = int_value($in['variant_id'] ?? null);
    if (!$variantId || $variantId < 1) fail('Select a valid product variant.');

    $allowedTypes = ['opening', 'production', 'restock', 'return', 'waste', 'adjustment'];
    $type = trim((string)($in['movement_type'] ?? ''));
    if (!in_array($type, $allowedTypes, true)) fail('Choose a valid movement type.');

    if (in_array($type, ['opening', 'adjustment'], true) && $user['role'] !== 'owner') {
        fail('Only the owner can record opening balances or manual stock adjustments.', 403);
    }

    $qtyChange = int_value($in['qty_change'] ?? null);
    if ($qtyChange === null || $qtyChange === 0) fail('Quantity change cannot be zero.');

    if (in_array($type, ['opening', 'production', 'restock', 'return'], true) && $qtyChange < 0) {
        $qtyChange = abs($qtyChange);
    }
    if ($type === 'waste' && $qtyChange > 0) {
        $qtyChange = -abs($qtyChange);
    }

    $remarks = str_field($in, 'remarks', 255, in_array($type, ['waste', 'adjustment'], true), 'Reason / remarks');

    $movementId = tx(function (PDO $pdo) use ($user, $variantId, $type, $qtyChange, $remarks) {
        // Row-level lock on the variant serializes concurrent stock deductions safely.
        $lockVar = $pdo->prepare('SELECT variant_id, sku, variant_name FROM product_variant WHERE variant_id = ? FOR UPDATE');
        $lockVar->execute([$variantId]);
        $variant = $lockVar->fetch();
        if (!$variant) fail('Product variant not found.', 404);

        $chk = $pdo->prepare('SELECT COALESCE(SUM(qty_change), 0) FROM inventory_movement WHERE variant_id = ?');
        $chk->execute([$variantId]);
        $currentStock = (int)$chk->fetchColumn();
        if ($currentStock + $qtyChange < 0) {
            fail("Insufficient stock for this deduction. Current stock is $currentStock.");
        }

        $stmt = $pdo->prepare('INSERT INTO inventory_movement (variant_id, employee_id, sale_item_id, movement_date, movement_type, qty_change, remarks) VALUES (?, ?, NULL, ?, ?, ?, ?)');
        $stmt->execute([$variantId, $user['employee_id'], now_sql(), $type, $qtyChange, $remarks]);
        $newId = (int)$pdo->lastInsertId();

        $signed = $qtyChange > 0 ? "+$qtyChange" : (string)$qtyChange;
        $note = $remarks ? " — $remarks" : '';
        record_audit($user, 'inventory_movement', 'inventory_movement', $newId, ucfirst($type) . " $signed for SKU {$variant['sku']}{$note}", $pdo);
        return $newId;
    });

    ok([
        'movement_id' => $movementId,
        'movements' => list_movements(),
    ] + catalog_snapshot(), 201);
}
