# SweetSync · Aying's Homemade Pastillas

SweetSync is the sales, inventory, and business management system for **Aying's Homemade Pastillas**, a family pastillas business in Cabiao, Nueva Ecija and Santa Ana, Pampanga, Philippines (est. 1995).

## Local Development with Laragon + PHP API

The React + TypeScript frontend communicates with the PHP + MySQL API (`laragon-api/api.php`) and is architected for future Node.js / Express + Railway MySQL 8 deployment.

### 1. Import the Database

1. Start **Apache** and **MySQL** in Laragon.
2. Open HeidiSQL or phpMyAdmin.
3. Import your `sweetsync.sql` dump. It creates the `sweetsync` database, tables (`category`, `employee`, `role`, `product`, `product_variant`, `inventory_movement`, `sale`, `sale_item`, `payment`, `vendor`), and views (`vw_product_stock`, `vw_sale_summary`).

### 2. Install the PHP API in Laragon

1. Copy the `laragon-api` folder (including `config.php`, `api.php`, `lib/`, and `handlers/`) to `C:\laragon\www\sweetsync-api`.
2. Confirm this file exists: `C:\laragon\www\sweetsync-api\api.php`.
3. `config.php` uses Laragon defaults (`127.0.0.1`, database `sweetsync`, user `root`, empty password) and also supports environment variables (`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS`, `ALLOWED_ORIGINS`).
4. If the `employee` table is empty, open `http://localhost/sweetsync-api/setup-owner.php` to create the first Owner/Admin account, then delete `setup-owner.php`.

### 3. Run the React Frontend

From this project folder:

```bash
pnpm install
pnpm dev
```

Open `http://localhost:3000`. All browser API requests go through the same-origin `/api/proxy` route on the TanStack Start server (`src/routes/api.proxy.ts`), which forwards requests and session cookies to the PHP API (`PHP_API_URL`, defaulting to `http://localhost/sweetsync-api/api.php` in local development).

### Railway Production Deployment (Same-Origin Session Proxy)

In production on Railway, configure these **server-only** environment variables:

- **Frontend service** (`sweetsync-frontend-production`):
  - `PHP_API_URL=http://<php-service-name>.railway.internal/api.php` *(recommended Railway private networking; or `https://sweetsync-production.up.railway.app/api.php`)*
  - `PUBLIC_APP_ORIGIN=https://sweetsync-frontend-production.up.railway.app`
- **PHP Backend service** (`sweetsync-production`):
  - `SESSION_SAVE_PATH=/data/php-sessions` *(path on your persistent Railway Volume so sessions survive restarts)*
  - `SESSION_SAMESITE=Lax`
  - `UPLOAD_DIR=/data/uploads/products`
  - `UPLOAD_BASE_URL=https://sweetsync-production.up.railway.app/uploads/products`

### Working Features Connected to MySQL

- **Authentication & Employee Accounts**: Session-based login (`?action=login`, `?action=me`, `?action=logout`), account profile name updates (`?action=update_profile`), bcrypt password changes (`?action=change_password`), and owner-only employee creation (`?action=users`, `?action=create_user`).
- **Vendor Management (Suppliers)**: Full directory, search/filter, supplier profile view, create/edit (`?action=vendor_save`), and owner-only delete with foreign-key protection (`?action=vendor_delete`) backed by the MySQL `vendor` table.
- **Products & Product Variants**: Full catalog listing of all 31 real products and 44 SKU variants from `sweetsync.sql`, category & status filters, add/edit products (`?action=product_save`), add/edit SKU variants & selling prices (`?action=variant_save`), and activate/deactivate variants with confirmation (`?action=variant_toggle`).
- **Inventory Management**: Variant stock calculated strictly from `SUM(inventory_movement.qty_change)`, receive/restock, manual adjustments, waste/damage recording with required remarks (`?action=movement_create`), and filterable movement history (`?action=movements`).
- **Sales Counter (POS) & Sales History**: Walk-in transactions (`vendor_id = NULL`), variant selection, quantities, discounts, cash change calculator, receipt generation, automatic inventory movement deduction on completed sales with double-deduction safeguards (`?action=sale_create`), and status updates / voiding with automatic stock return (`?action=sale_status`).
- **Reports**: Daily, weekly, monthly, yearly, and custom date-range analytics, revenue timeline, payment method share, best-selling products & revenue contribution, inventory movement summaries, printable layout, and CSV exports.
- **Settings**: Business profile, receipt formatting, inventory thresholds, display preferences, and live MySQL account profile & password updates.
