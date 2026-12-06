-- ============================================================================
-- SweetSync Migration 004 — Multi-Branch Foundation & Test-Data Isolation
-- ============================================================================
-- IMPORTANT SAFETY & DEPLOYMENT RULES:
--   1. DO NOT RUN THIS AGAINST RAILWAY WITHOUT TAKING A FULL `mysqldump` BACKUP FIRST.
--   2. Deploy the branch-aware PHP backend and frontend FIRST inside a brief
--      maintenance window (the PHP backend degrades cleanly before Migration 004
--      runs and fails closed with HTTP 503 if Migration 004 is half-applied).
--   3. Pause live counter writes during SQL execution; then run Pre-Check,
--      Step 1, Step 2, and the Verification Checkpoint together.
--      (Never leave the old PHP backend serving writes after Step 2, because
--       Step 2 sets DEFAULT 1 on is_test_data until Step 3 runs.)
--   4. Once Verification Checkpoint counts match, run Step 3 (which enforces
--      `branch_id IS NOT NULL` on genuine `is_test_data = 0` rows) and Step 4.
--   5. Supplier Purchases (Migration 005) are intentionally excluded from this file.
--
-- GUARANTEES:
--   * Zero rows deleted or overwritten.
--   * Existing 34 `sale` rows and 160 `inventory_movement` rows stay preserved
--     with `branch_id = NULL` and `is_test_data = 1` (atomically via column default).
--   * Related `sale_item`, `payment`, and `xendit_payment_session` rows inherit
--     test/live classification from `sale` via `sale_id` FK (3NF).
--   * Existing `audit_log` rows keep `branch_id = NULL` with NO test/live
--     classification column; historical logs remain fully intact and visible.
--   * Existing `employee` accounts keep `branch_id = NULL` (no automatic staff assignment).
--   * Existing `vw_product_stock` and `vw_sale_summary` views remain UNTOUCHED.
--   * Receipt numbers (`sale.receipt_no`, e.g. `AY-1001`) remain globally unique.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- PRE-CHECK (READ-ONLY): Confirm `inventory_movement.movement_type` is VARCHAR
-- (not ENUM) and inspect CHECK constraints before adding 'opening' movements.
-- ----------------------------------------------------------------------------
SELECT
  `COLUMN_NAME`,
  `DATA_TYPE`,
  `COLUMN_TYPE`,
  `IS_NULLABLE`,
  `COLUMN_DEFAULT`
FROM `INFORMATION_SCHEMA`.`COLUMNS`
WHERE `TABLE_SCHEMA` = DATABASE()
  AND `TABLE_NAME` = 'inventory_movement'
  AND `COLUMN_NAME` = 'movement_type';

SELECT
  `CONSTRAINT_NAME`,
  `CHECK_CLAUSE`
FROM `INFORMATION_SCHEMA`.`CHECK_CONSTRAINTS`
WHERE `CONSTRAINT_SCHEMA` = DATABASE()
  AND `CONSTRAINT_NAME` LIKE '%inventory_movement%';

-- ----------------------------------------------------------------------------
-- STEP 1: Create `branch` table and seed Cabiao (CAB) & Pampanga (PAM)
-- NOTE: The addresses below are GENERAL PLACEHOLDERS only (not verified
-- street addresses). The Owner/Admin can update exact branch addresses and
-- phone numbers later from SweetSync -> Settings -> Branch Locations.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `branch` (
  `branch_id` INT NOT NULL AUTO_INCREMENT,
  `branch_code` VARCHAR(15) COLLATE utf8mb4_unicode_ci NOT NULL,
  `branch_name` VARCHAR(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `address` VARCHAR(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `phone` VARCHAR(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`branch_id`),
  UNIQUE KEY `uq_branch_code` (`branch_code`),
  UNIQUE KEY `uq_branch_name` (`branch_name`),
  CONSTRAINT `chk_branch_active` CHECK (`is_active` IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- General placeholder addresses; Owner can edit verified addresses in Settings later
INSERT IGNORE INTO `branch` (`branch_code`, `branch_name`, `address`, `phone`, `is_active`) VALUES
  ('CAB', 'Cabiao Branch', 'Cabiao, Nueva Ecija, Philippines', NULL, 1),
  ('PAM', 'Pampanga Branch', 'Pampanga, Philippines', NULL, 1);

-- ----------------------------------------------------------------------------
-- STEP 2: Add nullable `branch_id` and `is_test_data` flags on transactions
--         Existing `sale` and `inventory_movement` rows atomically receive
--         `is_test_data = 1` with `branch_id = NULL` without table-wide UPDATEs.
--         Existing `audit_log` rows keep `branch_id = NULL` without classification.
-- ----------------------------------------------------------------------------

-- 2a) employee: NULL for Owner/Admin (accesses all branches); Staff remain NULL until assigned by Owner
ALTER TABLE `employee`
  ADD COLUMN `branch_id` INT NULL DEFAULT NULL AFTER `role_id`,
  ADD KEY `idx_employee_branch` (`branch_id`),
  ADD CONSTRAINT `fk_employee_branch`
    FOREIGN KEY (`branch_id`) REFERENCES `branch` (`branch_id`)
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- 2b) sale: existing archived test sales get branch_id = NULL, is_test_data = 1
ALTER TABLE `sale`
  ADD COLUMN `branch_id` INT NULL DEFAULT NULL AFTER `employee_id`,
  ADD COLUMN `is_test_data` TINYINT(1) NOT NULL DEFAULT 1 AFTER `discount`,
  ADD KEY `idx_sale_branch_test_date` (`is_test_data`, `branch_id`, `sale_date`),
  ADD CONSTRAINT `fk_sale_branch`
    FOREIGN KEY (`branch_id`) REFERENCES `branch` (`branch_id`)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `chk_sale_is_test_data` CHECK (`is_test_data` IN (0, 1));

-- 2c) inventory_movement: existing archived test movements get branch_id = NULL, is_test_data = 1
ALTER TABLE `inventory_movement`
  ADD COLUMN `branch_id` INT NULL DEFAULT NULL AFTER `employee_id`,
  ADD COLUMN `is_test_data` TINYINT(1) NOT NULL DEFAULT 1 AFTER `remarks`,
  ADD KEY `idx_inv_move_test_branch_variant` (`is_test_data`, `branch_id`, `variant_id`),
  ADD KEY `idx_inv_move_test_branch_date` (`is_test_data`, `branch_id`, `movement_date`),
  ADD CONSTRAINT `fk_inventory_movement_branch`
    FOREIGN KEY (`branch_id`) REFERENCES `branch` (`branch_id`)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `chk_inv_move_is_test_data` CHECK (`is_test_data` IN (0, 1));

-- 2d) audit_log: preserve historical audit records without test/live classification.
--     Existing records remain branch_id = NULL.
--     New transaction-related audit entries may inherit branch context
--     from their associated sale or inventory movement.
ALTER TABLE `audit_log`
  ADD COLUMN `branch_id` INT NULL DEFAULT NULL AFTER `employee_id`,
  ADD KEY `idx_audit_branch_created` (`branch_id`, `created_at`),
  ADD CONSTRAINT `fk_audit_log_branch`
    FOREIGN KEY (`branch_id`) REFERENCES `branch` (`branch_id`)
    ON DELETE SET NULL ON UPDATE CASCADE;

-- ----------------------------------------------------------------------------
-- VERIFICATION CHECKPOINT (READ-ONLY — inspect counts before running Step 3!)
-- Expected: 34 test sales (branch_id NULL), 160 test movements (branch_id NULL),
--           0 mismatched sale/movement flags, all historical audit_log rows with
--           branch_id = NULL, and all employees branch_id = NULL.
-- ----------------------------------------------------------------------------
SELECT `branch_id`, `branch_code`, `branch_name`, `address`, `is_active`
FROM `branch`
ORDER BY `branch_id`;

SELECT `is_test_data`, `branch_id`, COUNT(*) AS `sale_count`, MIN(`sale_date`) AS `earliest`, MAX(`sale_date`) AS `latest`
FROM `sale`
GROUP BY `is_test_data`, `branch_id`;

SELECT `is_test_data`, `branch_id`, COUNT(*) AS `movement_count`, MIN(`movement_date`) AS `earliest`, MAX(`movement_date`) AS `latest`
FROM `inventory_movement`
GROUP BY `is_test_data`, `branch_id`;

-- Check B: Verify zero test/live or branch mismatches between sales and linked sale movements
SELECT COUNT(*) AS `mismatched_sale_movements`
FROM `inventory_movement` im
JOIN `sale_item` si ON si.`sale_item_id` = im.`sale_item_id`
JOIN `sale` s ON s.`sale_id` = si.`sale_id`
WHERE im.`is_test_data` <> s.`is_test_data`
   OR NOT (im.`branch_id` <=> s.`branch_id`);

-- Verify related payment & Xendit rows inherit archived test status cleanly via sale_id
SELECT s.`is_test_data`, COUNT(*) AS `payment_count`
FROM `payment` p
JOIN `sale` s ON s.`sale_id` = p.`sale_id`
GROUP BY s.`is_test_data`;

SELECT `branch_id`, COUNT(*) AS `audit_count`
FROM `audit_log`
GROUP BY `branch_id`;

SELECT e.`employee_id`, e.`full_name`, e.`username`, r.`role_name`, e.`branch_id`, e.`is_active`
FROM `employee` e
JOIN `role` r ON r.`role_id` = e.`role_id`
ORDER BY e.`employee_id`;

-- ----------------------------------------------------------------------------
-- STEP 3: Flip defaults to 0 (genuine) and enforce branch_id on genuine records
--         RUN THIS ONLY AFTER DEPLOYING THE BRANCH-AWARE PHP BACKEND!
-- ----------------------------------------------------------------------------
ALTER TABLE `sale`
  ALTER COLUMN `is_test_data` SET DEFAULT 0,
  ADD CONSTRAINT `chk_sale_branch_or_test`
    CHECK (`is_test_data` = 1 OR `branch_id` IS NOT NULL);

ALTER TABLE `inventory_movement`
  ALTER COLUMN `is_test_data` SET DEFAULT 0,
  ADD CONSTRAINT `chk_inv_move_branch_or_test`
    CHECK (`is_test_data` = 1 OR `branch_id` IS NOT NULL);

-- ----------------------------------------------------------------------------
-- STEP 4: Additive branch-aware live SQL views
--         Existing `vw_product_stock` and `vw_sale_summary` remain UNTOUCHED.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW `vw_branch_product_stock` AS
SELECT
  b.`branch_id`,
  b.`branch_code`,
  b.`branch_name`,
  pv.`variant_id`,
  pv.`sku`,
  p.`product_code`,
  p.`product_name`,
  pv.`variant_name`,
  pv.`price`,
  pv.`is_active`,
  COALESCE(SUM(im.`qty_change`), 0) AS `stock_qty`,
  COUNT(im.`movement_id`) AS `movement_count`
FROM `branch` b
CROSS JOIN `product_variant` pv
JOIN `product` p ON p.`product_id` = pv.`product_id`
LEFT JOIN `inventory_movement` im
  ON im.`variant_id` = pv.`variant_id`
  AND im.`branch_id` = b.`branch_id`
  AND im.`is_test_data` = 0
GROUP BY
  b.`branch_id`, b.`branch_code`, b.`branch_name`,
  pv.`variant_id`, pv.`sku`, p.`product_code`, p.`product_name`,
  pv.`variant_name`, pv.`price`, pv.`is_active`;

CREATE OR REPLACE VIEW `vw_live_sale_summary` AS
SELECT
  s.`sale_id`,
  s.`branch_id`,
  b.`branch_code`,
  b.`branch_name`,
  s.`receipt_no`,
  s.`sale_date`,
  s.`sale_status`,
  s.`employee_id`,
  COALESCE(items.`subtotal`, 0) AS `subtotal`,
  s.`discount`,
  GREATEST(COALESCE(items.`subtotal`, 0) - s.`discount`, 0) AS `total_due`,
  COALESCE(payments.`net_paid`, 0) AS `net_paid`
FROM `sale` s
JOIN `branch` b ON b.`branch_id` = s.`branch_id`
LEFT JOIN (
  SELECT `sale_id`, SUM(`qty` * `unit_price`) AS `subtotal`
  FROM `sale_item`
  GROUP BY `sale_id`
) items ON items.`sale_id` = s.`sale_id`
LEFT JOIN (
  SELECT `sale_id`,
         SUM(CASE WHEN `payment_type` = 'payment' THEN `amount` ELSE -`amount` END) AS `net_paid`
  FROM `payment`
  GROUP BY `sale_id`
) payments ON payments.`sale_id` = s.`sale_id`
WHERE s.`is_test_data` = 0;
