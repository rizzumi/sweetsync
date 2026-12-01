-- ============================================================================
-- SweetSync Migration 002 — Optional Additive Sample Data for IT213 Evaluation
-- ============================================================================
-- PURPOSE:
--   Adds 20+ realistic business records (suppliers, opening/restock movements,
--   and walk-in sales) so charts, pagination, reports, and filters can be
--   demonstrated live during IT213 evaluation.
--
-- SAFETY GUARANTEES:
--   * Does NOT delete, truncate, or overwrite existing products, variants,
--     uploaded photo_url values, employees, or prior transactions.
--   * Uses INSERT IGNORE / unique keys (vendor.email, sale.receipt_no) so
--     running it more than once will not duplicate records.
--   * Dynamically looks up the first active employee_id from `employee`
--     without modifying any passwords or accounts.
--   * REVIEW CAREFULLY AND BACK UP YOUR DATABASE BEFORE RUNNING.
-- ============================================================================

SET @eval_emp_id := (SELECT employee_id FROM employee WHERE is_active = 1 ORDER BY employee_id ASC LIMIT 1);

-- 1) 8 Supplier Vendors (additive, skipped if email already exists)
INSERT IGNORE INTO `vendor` (`first_name`, `last_name`, `phone`, `email`, `address`, `date_registered`) VALUES
  ('Danilo', 'Cabiao Dairy Cooperative', '0917 441 1020', 'dairy.cabiao@suppliers.ph', 'San Roque, Cabiao, Nueva Ecija', '2025-01-12'),
  ('Marissa', 'Nueva Ecija Sugar Trading', '0918 552 3311', 'sugar.ne@suppliers.ph', 'Gapan City, Nueva Ecija', '2025-02-05'),
  ('Roberto', 'Bulacan Pabalat Packaging', '0927 610 4488', 'pabalat.pack@suppliers.ph', 'San Miguel, Bulacan', '2025-03-18'),
  ('Elena', 'Central Luzon Glass Jars', '0919 820 5510', 'jars.centralluzon@suppliers.ph', 'Cabanatuan City, Nueva Ecija', '2025-04-22'),
  ('Arturo', 'Pampanga Dried Fruit Supply', '0905 339 7741', 'fruits.pampanga@suppliers.ph', 'San Fernando, Pampanga', '2025-05-14'),
  ('Lourdes', 'San Isidro Bakery Ingredients', '0936 701 8822', 'bakery.sanisidro@suppliers.ph', 'San Isidro, Nueva Ecija', '2025-06-09'),
  ('Ramon', 'Sta. Rosa Beverage Distributors', '0947 215 9903', 'drinks.starosa@suppliers.ph', 'Santa Rosa, Nueva Ecija', '2025-07-19'),
  ('Teresita', 'Arayat Nuts & Flavorings', '0916 884 2219', 'flavors.arayat@suppliers.ph', 'Arayat, Pampanga', '2025-08-27');

-- 2) Opening / Production Inventory Movements for existing variants that currently have 0 movements
--    (Only inserts for variants with NO existing inventory_movement rows so live stock is never altered!)
INSERT INTO `inventory_movement` (`variant_id`, `employee_id`, `sale_item_id`, `movement_date`, `movement_type`, `qty_change`, `remarks`)
SELECT
  pv.variant_id,
  @eval_emp_id,
  NULL,
  DATE_SUB(NOW(), INTERVAL 10 DAY),
  'opening',
  CASE
    WHEN pv.variant_id % 5 = 0 THEN 8
    WHEN pv.variant_id % 3 = 0 THEN 15
    ELSE 30
  END,
  'Initial evaluation opening stock balance'
FROM `product_variant` pv
LEFT JOIN `inventory_movement` im ON im.variant_id = pv.variant_id
WHERE im.movement_id IS NULL
  AND pv.is_active = 1
  AND @eval_emp_id IS NOT NULL;

-- 3) 8 Sample Completed Walk-In Sales across the past 7 days (idempotent via unique receipt_no AY-9001..AY-9008)
INSERT IGNORE INTO `sale` (`receipt_no`, `sale_date`, `vendor_id`, `employee_id`, `sale_status`, `discount`) VALUES
  ('AY-9001', DATE_SUB(NOW(), INTERVAL 6 DAY), NULL, @eval_emp_id, 'completed', 0.00),
  ('AY-9002', DATE_SUB(NOW(), INTERVAL 5 DAY), NULL, @eval_emp_id, 'completed', 20.00),
  ('AY-9003', DATE_SUB(NOW(), INTERVAL 4 DAY), NULL, @eval_emp_id, 'completed', 0.00),
  ('AY-9004', DATE_SUB(NOW(), INTERVAL 3 DAY), NULL, @eval_emp_id, 'completed', 0.00),
  ('AY-9005', DATE_SUB(NOW(), INTERVAL 2 DAY), NULL, @eval_emp_id, 'completed', 15.00),
  ('AY-9006', DATE_SUB(NOW(), INTERVAL 1 DAY), NULL, @eval_emp_id, 'completed', 0.00),
  ('AY-9007', DATE_SUB(NOW(), INTERVAL 3 HOUR), NULL, @eval_emp_id, 'completed', 0.00),
  ('AY-9008', DATE_SUB(NOW(), INTERVAL 1 HOUR), NULL, @eval_emp_id, 'draft', 0.00);

-- Attach line items for AY-9001..AY-9008 (INSERT IGNORE uses uq_sale_item_sale_variant)
INSERT IGNORE INTO `sale_item` (`sale_id`, `variant_id`, `qty`, `unit_price`)
SELECT s.sale_id, pv.variant_id,
  CASE s.receipt_no
    WHEN 'AY-9001' THEN 2
    WHEN 'AY-9002' THEN 3
    WHEN 'AY-9003' THEN 2
    WHEN 'AY-9004' THEN 4
    WHEN 'AY-9005' THEN 2
    WHEN 'AY-9006' THEN 3
    WHEN 'AY-9007' THEN 2
    ELSE 1
  END,
  pv.price
FROM `sale` s
JOIN `product_variant` pv ON pv.variant_id = (
  CASE s.receipt_no
    WHEN 'AY-9001' THEN 1
    WHEN 'AY-9002' THEN 5
    WHEN 'AY-9003' THEN 6
    WHEN 'AY-9004' THEN 11
    WHEN 'AY-9005' THEN 15
    WHEN 'AY-9006' THEN 20
    WHEN 'AY-9007' THEN 51
    ELSE 2
  END
)
WHERE s.receipt_no BETWEEN 'AY-9001' AND 'AY-9008'
  AND pv.price IS NOT NULL;

-- Payments for the completed evaluation sales (only if not yet recorded)
INSERT INTO `payment` (`sale_id`, `employee_id`, `payment_date`, `payment_method`, `payment_type`, `amount`, `reference_no`)
SELECT
  s.sale_id,
  s.employee_id,
  s.sale_date,
  CASE s.receipt_no
    WHEN 'AY-9001' THEN 'cash'
    WHEN 'AY-9002' THEN 'gcash'
    WHEN 'AY-9003' THEN 'cash'
    WHEN 'AY-9004' THEN 'bank_transfer'
    WHEN 'AY-9005' THEN 'gcash'
    WHEN 'AY-9006' THEN 'cash'
    ELSE 'cash'
  END,
  'payment',
  GREATEST(SUM(si.qty * si.unit_price) - s.discount, 0.01),
  CASE s.receipt_no
    WHEN 'AY-9002' THEN 'GCash Ref #EVAL-9002'
    WHEN 'AY-9004' THEN 'BPI Ref #EVAL-9004'
    WHEN 'AY-9005' THEN 'GCash Ref #EVAL-9005'
    ELSE NULL
  END
FROM `sale` s
JOIN `sale_item` si ON si.sale_id = s.sale_id
LEFT JOIN `payment` p ON p.sale_id = s.sale_id
WHERE s.receipt_no BETWEEN 'AY-9001' AND 'AY-9007'
  AND s.sale_status = 'completed'
  AND p.payment_id IS NULL
GROUP BY s.sale_id, s.employee_id, s.sale_date, s.receipt_no, s.discount;

-- Inventory sale deductions for AY-9001..AY-9007 (guarded against double deduction)
INSERT INTO `inventory_movement` (`variant_id`, `employee_id`, `sale_item_id`, `movement_date`, `movement_type`, `qty_change`, `remarks`)
SELECT
  si.variant_id,
  s.employee_id,
  si.sale_item_id,
  s.sale_date,
  'sale',
  -si.qty,
  CONCAT('Sale ', s.receipt_no)
FROM `sale` s
JOIN `sale_item` si ON si.sale_id = s.sale_id
LEFT JOIN `inventory_movement` im ON im.sale_item_id = si.sale_item_id AND im.movement_type = 'sale'
WHERE s.receipt_no BETWEEN 'AY-9001' AND 'AY-9007'
  AND s.sale_status = 'completed'
  AND im.movement_id IS NULL;
