# SweetSync — IT213 Advanced DBMS Evaluation, Backup Plan & Presentation Guide

**System:** SweetSync — Sales, Inventory, and Business Management System for *Aying's Homemade Pastillas*  
**Standard:** ISO/IEC 25010:2023 Website Evaluation Checklist (IT213 Advanced Database Management Systems)  
**Architecture:** React 19 + TypeScript + TanStack Start Frontend → Same-Origin `/api/proxy` → PHP 8 + PDO Prepared Statements → MySQL 8 (Railway) + Persistent Volume (`uploads/products/`)

---

## 1. Mandatory Pre-Migration Backup Plan (Protect Live Data & Photos!)

> **CRITICAL:** Group members have already uploaded product and variant photos on the live Railway website. **NEVER** drop tables, truncate tables, overwrite `photo_url`, delete Railway Volumes, or change `UPLOAD_DIR` / `UPLOAD_BASE_URL`.

### Step 1A — Backup Railway MySQL Database
Run `mysqldump` using the public MySQL connection credentials from your **Railway MySQL service → Variables / Connect tab** (keep credentials out of Git):

```bash
mysqldump \
  --host=<MYSQLHOST> \
  --port=<MYSQLPORT> \
  --user=<MYSQLUSER> \
  --password=<MYSQLPASSWORD> \
  --single-transaction \
  --routines \
  --triggers \
  --hex-blob \
  <MYSQLDATABASE> > sweetsync_backup_$(date +%Y%m%d_%H%M%S).sql
```

Verify the backup file is non-empty and contains your existing `photo_url` values:
```bash
grep -c "uploads/products/" sweetsync_backup_*.sql
```

### Step 1B — Verify Photo URLs & Persistent Volume
1. In your Railway PHP service, confirm the attached **Volume** mount path (where `UPLOAD_DIR` points) is **untouched** and not remounted/recreated.
2. Optionally export a quick CSV list of current `photo_url` values before running SQL:
   ```sql
   SELECT product_id, product_code, photo_url FROM product WHERE photo_url IS NOT NULL;
   SELECT variant_id, sku, photo_url FROM product_variant WHERE photo_url IS NOT NULL;
   ```
3. Keep a local copy of the uploaded image folder (or confirm Railway Volume snapshots/backups are enabled).

### Step 1C — Safe Additive SQL Execution Order
Only **after** verifying your backup:
1. Run `migrations/001_audit_log.sql` — purely additive `CREATE TABLE IF NOT EXISTS audit_log (...)`. Does **not** alter any existing table.
2. *(Optional for live grading demo)* Run `migrations/002_evaluation_sample_data.sql` — purely additive, idempotent (`INSERT IGNORE` / `LEFT JOIN ... IS NULL`):
   - Adds 8 realistic supplier vendors (only if their unique email does not already exist).
   - Adds opening stock movements **only** for variants that currently have **0** inventory movements.
   - Adds 8 sample completed sales (`AY-9001` through `AY-9008`) spread across the past 7 days with matching `sale_item`, `payment`, and `inventory_movement` rows (only if those receipt numbers do not already exist).
   - **Never** modifies `employee` passwords, existing `product.photo_url`, or existing `product_variant.photo_url`.

---

## 2. System Architecture & End-to-End Data Flow

```mermaid
flowchart LR
    Browser["Browser (React + TypeScript)"] -->|"Same-origin HTTPS<br/>/api/proxy?action=..."| Proxy["TanStack Start Server<br/>src/server/php-proxy.ts"]
    Proxy -->|"Server-to-server HTTPS<br/>Forwards PHPSESSID + CSRF check"| PHP["PHP 8 API<br/>laragon-api/api.php"]
    PHP -->|"PDO Prepared Statements<br/>Transactions & FOR UPDATE"| MySQL[("Railway MySQL 8<br/>(sweetsync DB)")]
    PHP -->|"Validated JPG/PNG/WebP<br/>prod-{id}-* / var-{id}-*"| Volume[("Railway Persistent Volume<br/>uploads/products/")]
    Browser -->|"GET /uploads/products/..."| Volume
```

### Why the Same-Origin `/api/proxy` Matters
- Both frontend and backend run on separate `*.up.railway.app` domains. Modern browsers (Firefox ETP, Safari ITP, Chrome third-party cookie restrictions) block cross-site `PHPSESSID` cookies.
- Routing all API calls through `/api/proxy` makes `PHPSESSID` a **first-party, same-origin, `HttpOnly`, `Secure`, `SameSite=Lax` cookie**.
- `php-proxy.ts` enforces a fixed backend target (`PHP_API_URL` — prevents open-proxy SSRF), strips hop-by-hop headers, and requires `X-Requested-With: SweetSync` + same-origin `Origin` verification on `POST` requests (CSRF protection).

---

## 3. Database Schema & Entity-Relationship Diagram

```mermaid
erDiagram
    category ||--o{ product : "classifies"
    product ||--o{ product_variant : "has SKUs"
    employee ||--o{ sale : "records"
    employee ||--o{ payment : "collects"
    employee ||--o{ inventory_movement : "logs"
    employee ||--o{ audit_log : "performs"
    vendor ||--o{ sale : "optional FK (NULL for walk-in)"
    sale ||--o{ sale_item : "contains"
    sale ||--o{ payment : "paid by"
    product_variant ||--o{ sale_item : "sold as"
    product_variant ||--o{ inventory_movement : "stock ledger"
    sale_item ||--o{ inventory_movement : "deducts / returns"
```

### Core Relational Integrity & Constraints
| Table | Primary Key | Unique Constraints | Foreign Keys | Business / CHECK Rules |
|---|---|---|---|---|
| `category` | `category_id` | `category_code`, `category_name` | — | 4 official categories (`BEST`, `NEW`, `OTHER`, `DRINK`) |
| `product` | `product_id` | `product_code`, `product_name` | `category_id → category(category_id)` (`RESTRICT` on delete, `CASCADE` on update) | Nullable `photo_url` stores path/URL only (never BLOB) |
| `product_variant` | `variant_id` | `sku`, `(product_id, variant_name)` | `product_id → product(product_id)` (`RESTRICT` / `CASCADE`) | `price > 0` or `NULL`; active variants require a positive price; nullable `photo_url` for per-SKU images; **no duplicate `stock_qty` column** (3NF!) |
| `vendor` | `vendor_id` | `email` | — | Suppliers of ingredients & packaging; `first_name`, `last_name`, `date_registered` required |
| `employee` | `employee_id` | `username` | — | `role IN ('owner', 'staff')`, `password_hash` (bcrypt via `password_hash()`), `is_active` |
| `sale` | `sale_id` | `receipt_no` | `employee_id → employee`, `vendor_id → vendor` (`NULL` for walk-in sales) | `sale_status IN ('draft', 'completed', 'voided')`, `discount >= 0` |
| `sale_item` | `sale_item_id` | `(sale_id, variant_id)` | `sale_id → sale`, `variant_id → product_variant` | `qty > 0`, `unit_price >= 0` |
| `payment` | `payment_id` | — | `sale_id → sale`, `employee_id → employee` | `payment_method IN ('cash','gcash','bank_transfer','card','other')`, `amount > 0` |
| `inventory_movement` | `movement_id` | — | `variant_id → product_variant`, `employee_id → employee`, `sale_item_id → sale_item` | Immutable stock ledger; `qty_change <> 0`; live stock = `COALESCE(SUM(qty_change), 0)` |
| `audit_log` | `audit_id` | — | `employee_id → employee` (`ON DELETE SET NULL`) | Owner-visible accountability trail of logins, CRUD, stock changes, sales, and voids |

---

## 4. Role-Based Access Control (RBAC) Matrix — Enforced on PHP API & React UI

| Action / Endpoint | Owner / Admin | Staff | Enforcement Layer |
|---|:---:|:---:|---|
| Dashboard, Reports, CSV Export, Print | Allowed | Allowed | `requireUser()` |
| Record New Sale (`sale_create`) | Allowed (+ optional stock override) | Allowed (strict stock check, no override) | `requireUser()` + `$user['role'] === 'owner'` check for override |
| Complete Draft Sale (`sale_status` → `completed`) | Allowed | Allowed | `requireUser()` |
| **Void Sale** (`sale_status` → `voided`) | **Allowed** (with confirmation dialog) | **Blocked (HTTP 403)** | PHP `sales.php` |
| View Products & Variants (`catalog`) | Allowed | Allowed (view-only UI) | `requireUser()` |
| **Create / Edit Product, Variant, Photos, Archive** | **Allowed** | **Blocked (HTTP 403)** | PHP `catalog.php` `requireOwner()` |
| Record Daily Inventory (`restock`, `production`, `waste`, `return`) | Allowed | Allowed | `requireUser()` |
| **Opening Stock & Manual Stock Adjustments** | **Allowed** | **Blocked (HTTP 403)** | PHP `catalog.php` role check |
| View Suppliers / Vendors (`vendors`) | Allowed | Allowed (view-only UI) | `requireUser()` |
| **Add / Edit / Delete Supplier Vendor** | **Allowed** | **Blocked (HTTP 403)** | PHP `vendors.php` `requireOwner()` |
| **Users & Roles** (`users`, `create_user`, `toggle_user_status`) | **Allowed** | **Blocked (HTTP 403)** | PHP `auth.php` `requireOwner()` |
| **Audit Log** (`audit_logs`) | **Allowed** | **Blocked (HTTP 403)** | PHP `audit.php` `requireOwner()` |
| Own Profile & Password (`update_profile`, `change_password`) | Allowed | Allowed | `requireUser()` |

---

## 5. Transactions, Concurrency Control & Data Integrity (How to Explain in Defense)

1. **Atomic Sales (`tx()` in `handlers/sales.php`)**:
   - Recording a completed sale inserts into `sale`, `sale_item`, `payment`, `inventory_movement`, and `audit_log` inside **one MySQL transaction** (`BEGIN` … `COMMIT` / `ROLLBACK`).
   - If any item lacks stock or fails validation, the entire transaction rolls back — **zero half-saved receipts or orphaned payments**.
2. **Deadlock-Free Row-Level Locking (`SELECT ... FOR UPDATE`)**:
   - `deduct_sale_inventory()` locks affected `product_variant` rows in **ascending `variant_id` order** using `FOR UPDATE`, preventing deadlocks and preventing two simultaneous cashiers from selling the last box of Pastillas twice.
   - `handle_movement_create()` also wraps stock verification and insertion in `tx()` with `SELECT ... FROM product_variant WHERE variant_id = ? FOR UPDATE`.
3. **Duplicate-Submission Protection**:
   - Frontend forms (`NewSalePage`, `ProductFormBody`, `VariantFormBody`, `VendorFormBody`, `MovementFormBody`, `UsersPage`) use both disabled buttons and a synchronous `useRef` lock to block double-clicks.
   - `sale_create` also sends a per-order `client_request_id` (UUID); PHP rejects duplicate tokens in `$_SESSION['recent_sale_tokens']` with `HTTP 409 Conflict`.
4. **Optimistic Concurrency Control for Simultaneous Edits (`version_token`)**:
   - Products, variants, and vendors include a server-computed SHA-256 `version_token` of their current fields.
   - When saving an edit, PHP locks the row `FOR UPDATE`, recomputes the current token, and compares it with `expected_version`. If another user edited the record in the meantime, PHP returns `HTTP 409 Conflict` without overwriting their changes, and the frontend refreshes live data automatically.
5. **Derived Inventory (3NF Normalization)**:
   - Stock is never stored as a redundant mutable column on `product_variant`; it is always aggregated from `inventory_movement` (`COALESCE(SUM(qty_change), 0)`), eliminating update anomalies and providing a full movement ledger.

---

## 6. Module-by-Module Presentation Script

| Module | Route | Tables Involved | Key Talking Points for Evaluators |
|---|---|---|---|
| **Login & Auth** | `/` | `employee`, `audit_log` | Bcrypt password verification (`password_verify`), session regeneration (`session_regenerate_id(true)`), `HttpOnly` first-party cookie via `/api/proxy`, login/logout audit logging. |
| **Dashboard** | `/dashboard` | `sale`, `sale_item`, `payment`, `product_variant`, `category`, `inventory_movement`, `vendor` | 4 live KPI cards + **2 SVG charts** (1: Period/Category-reactive Revenue Trend; 2: Interactive Category / Payment Method Donut Chart) + Best Sellers + Low Stock alerts + live MySQL sync button. |
| **Record New Sale (POS)** | `/sale/new` | `sale`, `sale_item`, `payment`, `inventory_movement`, `product_variant`, `audit_log` | Walk-in counter checkout (`vendor_id = NULL`), per-variant SKU photos, atomic transaction, duplicate-submit guard (`client_request_id`), printable 80mm receipt. |
| **Sales History** | `/sales` | `sale`, `sale_item`, `payment`, `inventory_movement`, `audit_log` | Search/period/status/payment filters, pagination, CSV export, draft completion, and **Owner-only Void with confirmation modal** that restores stock via `return` movements. |
| **Products Management** | `/products` | `category`, `product`, `product_variant`, `inventory_movement`, `audit_log` | Master-detail product & SKU catalog, server-validated JPG/PNG/WebP product & per-variant photo uploads stored on Railway Volume, optimistic concurrency (`version_token`), pagination, Owner-only writes. |
| **Inventory Management** | `/inventory` | `inventory_movement`, `product_variant`, `product`, `employee`, `audit_log` | Ledger-derived live stock (`SUM(qty_change)`), paginated Stock Levels & Movement History tabs, CSV export, `FOR UPDATE` locking, Owner-only opening/adjustments. |
| **Vendors (Suppliers)** | `/customers` | `vendor`, `audit_log` | Supplier directory strictly separated from walk-in sales (`vendor_id = NULL` on counter sales), unique email constraint, FK delete protection, optimistic concurrency, pagination, CSV export. |
| **Reports** | `/reports` | `sale`, `sale_item`, `payment`, `inventory_movement`, `product_variant` | Daily/Weekly/Monthly/Yearly/Custom ranges, product revenue contribution, payment mix, inventory movement breakdown, formula-safe CSV exports, multi-page PDF/Print support. |
| **Users & Roles** | `/users` | `employee`, `audit_log` | Owner-only account creation (bcrypt hashing) and Activate/Deactivate toggle with confirmation dialog (cannot deactivate self). |
| **Audit Log** | `/audit-log` | `audit_log`, `employee` | Owner-only accountability table showing timestamp, employee, role, action badge, affected table & record ID, summary, filters, pagination, and CSV export. |
| **Settings** | `/settings` | `employee`, `audit_log` | Profile update and verified password change persisted in MySQL + receipt/counter preferences. |

---

## 7. Live Railway Evaluation Checklist (Run Before Grading)

1. **Test Accounts (No Hardcoded Passwords Changed)**:
   - Use your existing **Owner** account to sign in.
   - In **Users & Roles**, create a dedicated **Staff** evaluation account (e.g., `staff.eval`) if one does not already exist, so evaluators can verify both Owner and Staff permissions side-by-side.
2. **Verify Existing Photos Preserved**:
   - Open **Products Management** and confirm all previously uploaded product and variant images still render cleanly.
3. **Verify Dashboard Updates Live**:
   - Note Total Revenue & Units Sold on **Dashboard** → record a test sale in **Record New Sale** → return to **Dashboard** and confirm KPIs and both charts update immediately.
   - Toggle **Today / This week / This month / All time**, change the **Category filter**, and toggle **Category / Payment** on the Donut Chart.
4. **Verify Concurrency & Duplicate Protection**:
   - Open the same product/vendor in two browser tabs as Owner; save in Tab 1, then try saving stale data in Tab 2 → verify **HTTP 409 Conflict** warning appears without overwriting Tab 1's edit.
5. **Verify Server-Side RBAC**:
   - Sign in as **Staff**: confirm **Users & Roles** and **Audit Log** are hidden/blocked, **Products** and **Vendors** are view-only, **Adjust Quantity** is hidden in Inventory, and **Void Sale** is unavailable.
6. **Verify Audit Log & Exports**:
   - Sign back in as **Owner** → open **Audit Log** → verify recent login, sale, and edit events appear with timestamp and employee name.
   - Test **Export CSV** on Reports, Sales, Inventory, Vendors, and Audit Log, and test **Print Report** (Save as PDF) on **Reports**.
