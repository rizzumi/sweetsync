# SweetSync roadmap

SweetSync is the sales and business management system for **Aying's Homemade Pastillas** (Cabiao, Nueva Ecija, est. 1995). It gives the owner and staff one place for the counter, the kitchen and the books.

The work is split into small, self-contained milestones. Each one ships something the owner can use.

## ✅ Milestone 1 — Product surface (done)

- Branded sign-in screen with demo owner and staff accounts.
- App shell: burgundy sidebar, top bar with notifications and account menu, mobile bottom navigation and slide-out menu.
- **Dashboard**: greeting, Today / This week / This month KPIs, 14-day revenue trend, best sellers, recent transactions, low-stock alerts.
- **Record New Sale** (POS): product grid with search and categories, cart with quantity steppers, stock limits (owner override), customer search and quick registration, Cash / GCash / Bank Transfer, paid vs. awaiting payment, cash change, printable receipt.
- **Sales History**: search, period / status / method filters, summaries, pagination, CSV export, view receipt, mark as paid, owner-only cancel and restore (stock is returned).
- Read-only previews of Customers, Products, Inventory, Reports, Users & Roles and Settings.
- All data comes from `src/lib/fixtures.ts` through the client store in `src/lib/store.tsx`.

## Milestone 2 — Accounts and business profile

- Replace the demo session with real authentication (Netlify Identity). Use `owner` and `staff` roles, and enforce owner-only pages on the server.
- Users & Roles: add employee accounts, activate or deactivate them, reset passwords, view an activity log.
- Settings: edit the business name, tagline, logo upload (Netlify Blobs), receipt footer and default low-stock threshold. Add a change-password flow.

## Milestone 3 — Database for the catalog and the counter

- Netlify Database (Postgres + Drizzle) tables: `products`, `categories`, `customers`, `sales`, `sale_items`, `stock_movements`, `business_settings`.
- Move `recordSale`, `updateSaleStatus` and `addCustomer` in `store.tsx` to server functions. Keep stock deduction and returns in one transaction.
- Products: create, edit and archive products, upload photos, confirm placeholder prices.
- Inventory: receive stock, adjust counts with a reason, and view movement history with filters.
- Customers: full CRUD, a profile with purchase history, and recording a sale from a profile.
- Seed the database with the current fixtures, clearly labelled as sample data.

## Milestone 4 — Reports

- Daily, weekly, monthly and yearly reports: revenue, transactions, average sale and items sold.
- Product sales summary with share of revenue. Customer spending, top spenders and repeat customers.
- Printable reports and server-generated CSV exports.

## Milestone 5 — Polish and operations

- Offline-tolerant counter: queue sales while offline and sync later.
- Thermal-printer receipt layout and an optional QR code for GCash.
- Low-stock and pending-payment notifications by email.
- Accessibility and performance review, plus end-to-end tests for the sale flow.
