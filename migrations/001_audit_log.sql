-- ============================================================================
-- SweetSync Migration 001 — Additive Audit Log Table (IT213 / ISO 25010)
-- ============================================================================
-- SAFETY NOTICE:
--   * Purely ADDITIVE (CREATE TABLE IF NOT EXISTS only).
--   * Does NOT alter, drop, truncate, or modify any existing table,
--     product/variant photo_url, employee account, sale, or inventory record.
--   * Take a full mysqldump backup BEFORE executing on Railway MySQL.
-- ============================================================================

CREATE TABLE IF NOT EXISTS `audit_log` (
  `audit_id` BIGINT NOT NULL AUTO_INCREMENT,
  `employee_id` INT DEFAULT NULL,
  `employee_name` VARCHAR(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employee_role` VARCHAR(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `action_type` VARCHAR(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `entity_type` VARCHAR(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `entity_id` VARCHAR(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `summary` VARCHAR(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`audit_id`),
  KEY `idx_audit_log_created_at` (`created_at`),
  KEY `idx_audit_log_employee` (`employee_id`),
  KEY `idx_audit_log_entity` (`entity_type`, `action_type`),
  CONSTRAINT `fk_audit_log_employee`
    FOREIGN KEY (`employee_id`) REFERENCES `employee` (`employee_id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
