-- ============================================================================
-- SweetSync Migration 003 — Additive Xendit Payment Sessions Table (Test Mode)
-- ============================================================================
-- SAFETY NOTICE:
--   * Purely ADDITIVE (CREATE TABLE IF NOT EXISTS only).
--   * Does NOT alter, drop, truncate, or modify any existing table,
--     product/variant photo_url, employee account, sale, payment, or
--     inventory_movement record.
--   * Existing sales, payments, and CHECK constraints remain 100% intact.
--   * Take a full mysqldump backup BEFORE executing on Railway MySQL.
-- ============================================================================

CREATE TABLE IF NOT EXISTS `xendit_payment_session` (
  `xendit_session_id` BIGINT NOT NULL AUTO_INCREMENT,
  `sale_id` INT NOT NULL,
  `reference_id` VARCHAR(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `payment_session_id` VARCHAR(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `payment_request_id` VARCHAR(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `payment_id` VARCHAR(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `client_request_id` VARCHAR(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mode` VARCHAR(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PAYMENT_LINK',
  `session_status` VARCHAR(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `amount` DECIMAL(10,2) NOT NULL,
  `currency` CHAR(3) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PHP',
  `payment_channel` VARCHAR(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `payment_link_url` VARCHAR(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `expires_at` DATETIME DEFAULT NULL,
  `paid_at` DATETIME DEFAULT NULL,
  `last_webhook_event` VARCHAR(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `failure_reason` VARCHAR(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`xendit_session_id`),
  UNIQUE KEY `uq_xendit_reference_id` (`reference_id`),
  UNIQUE KEY `uq_xendit_payment_session_id` (`payment_session_id`),
  UNIQUE KEY `uq_xendit_client_request_id` (`client_request_id`),
  KEY `idx_xendit_sale_id` (`sale_id`, `xendit_session_id`),
  KEY `idx_xendit_status` (`session_status`, `created_at`),
CONSTRAINT `fk_xendit_session_sale`
  FOREIGN KEY (`sale_id`) REFERENCES `sale` (`sale_id`)
  ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `chk_xendit_amount_positive`
    CHECK (`amount` > 0),
  CONSTRAINT `chk_xendit_currency_php`
    CHECK (`currency` = 'PHP'),
  CONSTRAINT `chk_xendit_session_status`
    CHECK (`session_status` IN ('ACTIVE', 'COMPLETED', 'EXPIRED', 'FAILED', 'CANCELED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
